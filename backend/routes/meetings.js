import express from 'express';
import { query } from '../db.js';
import { authenticateToken } from '../middleware/auth.js';
import {
  asyncHandler, HttpError, mentorUserIdFromSno, requireOwnMentorId,
  requireStudentAccess, buildUpdate, requireOneOf,
} from '../utils/helpers.js';

const router = express.Router();

const ORDER = "ORDER BY meeting_date DESC, meeting_time DESC";

// Get meetings for a student (a mentor only sees their own with that student)
router.get('/student/:studentId', authenticateToken, asyncHandler(async (req, res) => {
  const studentId = requireStudentAccess(req);
  const isMentor = req.user.role === 'mentor';
  res.json(await query(
    `SELECT * FROM meetings WHERE student_id = ? ${isMentor ? "AND mentor_id = ?" : ""} ${ORDER}`,
    isMentor ? [studentId, req.user.id] : [studentId]
  ));
}));

// Get meetings for a mentor (mentorId is the mentor's sno)
router.get('/mentor/:mentorId', authenticateToken, asyncHandler(async (req, res) => {
  const mentorUserId = await requireOwnMentorId(req);
  res.json(await query(`SELECT * FROM meetings WHERE mentor_id = ? ${ORDER}`, [mentorUserId]));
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

  const result = await query(
    `INSERT INTO meetings (student_id, mentor_id, meeting_date, meeting_time, location, topic, notes, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'scheduled')`,
    [studentUserId, mentorUserId, meeting_date, meeting_time, location || null, topic || null, notes || null]
  );
  res.status(201).json({ id: result.insertId, message: "Meeting created successfully" });
}));

// Coordinators can change any meeting, everyone else only their own
const ownership = (user) =>
  user.role === 'coordinator'
    ? { clause: "", params: [] }
    : { clause: "AND (student_id = ? OR mentor_id = ?)", params: [user.id, user.id] };

// Update meeting
router.put('/:id', authenticateToken, asyncHandler(async (req, res) => {
  const { sets, params } = buildUpdate(req.body, ['meeting_date', 'meeting_time', 'location', 'topic', 'notes', 'status']);
  if (sets.length === 0) throw new HttpError(400, "No fields to update");
  if (req.body.status !== undefined) {
    requireOneOf(req.body.status, ['scheduled', 'completed', 'cancelled'], "status");
  }

  const own = ownership(req.user);
  const result = await query(
    `UPDATE meetings SET ${sets.join(', ')} WHERE id = ? ${own.clause}`,
    [...params, req.params.id, ...own.params]
  );
  if (result.affectedRows === 0) throw new HttpError(404, "Meeting not found or access denied");
  res.json({ message: "Meeting updated successfully" });
}));

// Delete meeting
router.delete('/:id', authenticateToken, asyncHandler(async (req, res) => {
  const own = ownership(req.user);
  const result = await query(`DELETE FROM meetings WHERE id = ? ${own.clause}`, [req.params.id, ...own.params]);
  if (result.affectedRows === 0) throw new HttpError(404, "Meeting not found or access denied");
  res.json({ message: "Meeting deleted successfully" });
}));

export default router;
