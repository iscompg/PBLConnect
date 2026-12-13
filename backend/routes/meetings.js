import express from 'express';
import { query, withTransaction } from '../db.js';
import { authenticateToken } from '../middleware/auth.js';
import {
  asyncHandler, HttpError, mentorUserIdFromSno, requireOwnMentorId,
  requireStudentAccess, buildUpdate, requireOneOf,
} from '../utils/helpers.js';
import { joinStudent, joinMentor, STUDENT_DETAILS, MENTOR_DETAILS } from '../utils/people.js';
import { MEETING_GROUP, SHARES_MEETING } from '../utils/groups.js';
import { acceptedProjectOf, releaseSlotOf, requireCanBook, requireMentorHasTime, requireWorkday } from '../utils/slots.js';

const router = express.Router();

const SELECT_MEETINGS = `SELECT mt.*, ${STUDENT_DETAILS}, ${MENTOR_DETAILS}, ${MEETING_GROUP}
  FROM meetings mt ${joinStudent("mt.student_id")} ${joinMentor("mt.mentor_id")}`;
const ORDER = "ORDER BY mt.meeting_date DESC, mt.meeting_time DESC";

// Get meetings for a student, including those their group booked (a mentor only sees their own with that student)
router.get('/student/:studentId', authenticateToken, asyncHandler(async (req, res) => {
  const studentId = requireStudentAccess(req);
  const isMentor = req.user.role === 'mentor';
  res.json(await query(
    `${SELECT_MEETINGS} WHERE (mt.student_id = ? OR ${SHARES_MEETING}) ${isMentor ? "AND mt.mentor_id = ?" : ""} ${ORDER}`,
    isMentor ? [studentId, studentId, studentId, req.user.id] : [studentId, studentId, studentId]
  ));
}));

// Get meetings for a mentor (mentorId is the mentor's sno)
router.get('/mentor/:mentorId', authenticateToken, asyncHandler(async (req, res) => {
  const mentorUserId = await requireOwnMentorId(req);
  res.json(await query(`${SELECT_MEETINGS} WHERE mt.mentor_id = ? ${ORDER}`, [mentorUserId]));
}));

// Create new meeting. Students and mentors are always one of the two parties;
// mentor_id in the body is the mentor's sno, student_id is users.id.
router.post('/', authenticateToken, asyncHandler(async (req, res) => {
  const { student_id, mentor_id, meeting_date, meeting_time, location, topic, notes } = req.body;
  const { id: userId, role } = req.user;

  if (!meeting_date || !meeting_time) throw new HttpError(400, "meeting_date and meeting_time are required");
  if (role !== 'student' && !student_id) throw new HttpError(400, "student_id is required");
  if (role !== 'mentor' && !mentor_id) throw new HttpError(400, "mentor_id is required");

  const studentUserId = role === 'student' ? userId : student_id;
  const mentorUserId = role === 'mentor' ? userId : await mentorUserIdFromSno(mentor_id);

  if (role !== 'student') {
    const students = await query("SELECT id FROM users WHERE id = ? AND role = 'student'", [studentUserId]);
    if (students.length === 0) throw new HttpError(404, "Student not found");
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(meeting_date) || isNaN(new Date(meeting_date))) {
    throw new HttpError(400, "meeting_date must be in YYYY-MM-DD format");
  }

  requireWorkday(meeting_date);

  const project = role === 'student' ? await acceptedProjectOf(userId) : null;
  const result = await withTransaction(async (tx) => {
    if (role === 'student') await requireCanBook(tx, userId, project, mentorUserId, meeting_date);
    else await requireMentorHasTime(tx, mentorUserId, studentUserId, meeting_date);
    return tx(
      `INSERT INTO meetings (student_id, mentor_id, meeting_date, meeting_time, location, topic, notes, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'scheduled')`,
      [studentUserId, mentorUserId, meeting_date, meeting_time, location || null, topic || null, notes || null]
    );
  });
  res.status(201).json({ id: result.insertId, message: "Meeting created successfully" });
}));

// Coordinators can change any meeting, everyone else only their own. A
// group's meeting belongs to all of its students.
const ownership = (user) =>
  user.role === 'coordinator'
    ? { clause: "", params: [] }
    : { clause: `AND (mt.student_id = ? OR mt.mentor_id = ? OR ${SHARES_MEETING})`, params: [user.id, user.id, user.id, user.id] };

// Update meeting. Students can only cancel it or change the topic and notes.
router.put('/:id', authenticateToken, asyncHandler(async (req, res) => {
  const { sets, params } = buildUpdate(
    req.body,
    req.user.role === 'student'
      ? ['topic', 'notes', 'status']
      : ['meeting_date', 'meeting_time', 'location', 'topic', 'notes', 'status']
  );
  if (sets.length === 0) throw new HttpError(400, "No fields to update");
  if (req.body.status !== undefined) {
    requireOneOf(
      req.body.status,
      req.user.role === 'student' ? ['cancelled'] : ['scheduled', 'completed', 'cancelled'],
      "status"
    );
  }

  if (req.body.meeting_date) requireWorkday(req.body.meeting_date);

  const own = ownership(req.user);
  await withTransaction(async (tx) => {
    const [meeting] = await tx(`SELECT mt.* FROM meetings mt WHERE mt.id = ? ${own.clause} FOR UPDATE`, [req.params.id, ...own.params]);
    if (!meeting) throw new HttpError(404, "Meeting not found or access denied");
    // Moving a meeting or bringing back a cancelled one needs room in that week
    const changed = { ...meeting, ...req.body };
    if (changed.meeting_date && changed.status !== 'cancelled' && (changed.meeting_date !== meeting.meeting_date || meeting.status === 'cancelled')) {
      await requireMentorHasTime(tx, meeting.mentor_id, meeting.student_id, changed.meeting_date, meeting.id);
    }
    const isMoved = changed.meeting_date !== meeting.meeting_date || String(changed.meeting_time).slice(0, 5) !== String(meeting.meeting_time).slice(0, 5);
    if (changed.status === 'cancelled' || isMoved) await releaseSlotOf(tx, meeting.id);
    await tx(`UPDATE meetings SET ${sets.join(', ')} WHERE id = ?`, [...params, meeting.id]);
  });
  res.json({ message: "Meeting updated successfully" });
}));

// Delete meeting
router.delete('/:id', authenticateToken, asyncHandler(async (req, res) => {
  const own = ownership(req.user);
  await withTransaction(async (tx) => {
    const [meeting] = await tx(`SELECT mt.id FROM meetings mt WHERE mt.id = ? ${own.clause} FOR UPDATE`, [req.params.id, ...own.params]);
    if (!meeting) throw new HttpError(404, "Meeting not found or access denied");
    await releaseSlotOf(tx, meeting.id);
    await tx("DELETE FROM meetings WHERE id = ?", [meeting.id]);
  });
  res.json({ message: "Meeting deleted successfully" });
}));

export default router;
