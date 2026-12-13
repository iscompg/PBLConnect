import express from 'express';
import { query, withTransaction } from '../db.js';
import { authenticateToken, authorizeRole } from '../middleware/auth.js';
import { asyncHandler, HttpError, mentorUserIdFromSno, buildUpdate, requireOneOf } from '../utils/helpers.js';
import { SLOT_MINUTES, OPENS, CLOSES } from '../utils/limits.js';
import { MEETING_GROUP } from '../utils/groups.js';
import { joinStudent, STUDENT_NAME } from '../utils/people.js';
import { acceptedProjectOf, bookingCheck, dayName, NOT_STARTED, requireCanBook, requireThisWeek, SAME_SLOT } from '../utils/slots.js';

const router = express.Router();

const TIME = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;

const validateTimes = (start, end) => {
  if (!TIME.test(start) || !TIME.test(end)) {
    throw new HttpError(400, "start_time and end_time must be in HH:MM format");
  }
  if (start.slice(0, 5) >= end.slice(0, 5)) {
    throw new HttpError(400, "end_time must be after start_time");
  }
  if (start.slice(0, 5) < OPENS || end.slice(0, 5) > CLOSES) {
    throw new HttpError(400, `Time slots must be between ${OPENS} and ${CLOSES}`);
  }
};

// Divides a free period into meetings, e.g. 10:00-11:00 into three of 20 minutes.
// Time left over at the end that is too short for a meeting is not used.
const divide = (start, end, minutes) => {
  const toMinutes = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
  const toTime = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  const parts = [];
  for (let from = toMinutes(start); from + minutes <= toMinutes(end); from += minutes) {
    parts.push([toTime(from), toTime(from + minutes)]);
  }
  return parts;
};

// A mentor's slots may not overlap. Pass the slot's own id when updating it.
const requireNoOverlap = async (run, mentorId, { slot_date, start_time, end_time }, ownId = 0) => {
  const [clash] = await run(
    `SELECT id FROM availability
     WHERE mentor_id = ? AND slot_date = ? AND start_time < ? AND end_time > ? AND id <> ? LIMIT 1`,
    [mentorId, slot_date, end_time, start_time, ownId]
  );
  if (clash) throw new HttpError(409, "You already have a slot at that time");
};

// Get a mentor's slots from today on (mentorId is the mentor's sno)
router.get('/mentor/:mentorId', authenticateToken, asyncHandler(async (req, res) => {
  const mentorUserId = await mentorUserIdFromSno(req.params.mentorId);

  // Only the mentor and coordinators may see who booked a slot
  const { id, role } = req.user;
  if (role === 'coordinator' || (role === 'mentor' && id === mentorUserId)) {
    return res.json(await query(
      `SELECT a.*, mt.id AS meeting_id, mt.meeting_date, ${STUDENT_NAME}, ${MEETING_GROUP}
       FROM availability a
       LEFT JOIN meetings mt ON a.status = 'booked' AND ${SAME_SLOT}
       ${joinStudent("mt.student_id")}
       WHERE a.mentor_id = ? AND a.slot_date >= CURDATE() ORDER BY a.slot_date, a.start_time`,
      [mentorUserId]
    ));
  }
  const slots = await query(
    `SELECT a.* FROM availability a WHERE a.mentor_id = ? AND ${NOT_STARTED} ORDER BY a.slot_date, a.start_time`,
    [mentorUserId]
  );
  const check = role === 'student' ? await bookingCheck(id, mentorUserId) : () => ({ can_book: false, week_full: false });
  res.json(slots.map((slot) => {
    const { can_book, week_full } = check(slot.slot_date);
    const isFree = slot.status === 'free';
    return { ...slot, can_book: isFree && can_book, week_full: isFree && week_full };
  }));
}));

// Add free time on a date of the current week. It is divided into slots of slot_minutes (20 or 15).
router.post('/', authenticateToken, authorizeRole(['mentor']), asyncHandler(async (req, res) => {
  const { slot_date, start_time, end_time, location, slot_minutes = SLOT_MINUTES[0] } = req.body;
  if (!slot_date || !start_time || !end_time) {
    throw new HttpError(400, "slot_date, start_time, and end_time are required");
  }
  validateTimes(start_time, end_time);
  requireThisWeek(slot_date, start_time);
  const minutes = Number(slot_minutes);
  requireOneOf(minutes, SLOT_MINUTES, "slot_minutes");
  const parts = divide(start_time, end_time, minutes);
  if (parts.length === 0) throw new HttpError(400, `The time must be at least ${minutes} minutes long`);

  const result = await withTransaction(async (tx) => {
    // Locks the mentor, so two requests at once cannot overlap
    await tx("SELECT id FROM users WHERE id = ? FOR UPDATE", [req.user.id]);
    await requireNoOverlap(tx, req.user.id, { slot_date, start_time, end_time });
    return tx(
      "INSERT INTO availability (mentor_id, slot_date, day, start_time, end_time, location, status) VALUES ?",
      [parts.map(([from, to]) => [req.user.id, slot_date, dayName(slot_date), from, to, location || null, 'free'])]
    );
  });
  res.status(201).json({ id: result.insertId, count: parts.length, message: `${parts.length} time slot(s) added` });
}));

// Update a slot (mentor) or book it (student)
router.put('/:id', authenticateToken, authorizeRole(['mentor', 'student']), asyncHandler(async (req, res) => {
  const { id } = req.params;

  if (req.user.role === 'mentor') {
    const [slot] = await query("SELECT * FROM availability WHERE id = ? AND mentor_id = ?", [id, req.user.id]);
    if (!slot) throw new HttpError(404, "Slot not found or access denied");

    const { sets, params } = buildUpdate(req.body, ['slot_date', 'start_time', 'end_time', 'location', 'status']);
    if (sets.length === 0) throw new HttpError(400, "No fields to update");
    const updated = { ...slot, ...req.body };
    requireOneOf(updated.status, ['free', 'booked'], "status");
    validateTimes(updated.start_time, updated.end_time);
    const moves = ['slot_date', 'start_time', 'end_time'].some((f) => req.body[f] !== undefined);
    if (slot.status === 'booked' && (moves || req.body.status !== undefined)) {
      throw new HttpError(409, "This slot is booked. Cancel the meeting first.");
    }
    if (moves) {
      requireThisWeek(updated.slot_date, updated.start_time);
      sets.push('day = ?');
      params.push(dayName(updated.slot_date));
    }
    await requireNoOverlap(query, req.user.id, updated, slot.id);

    await query(`UPDATE availability SET ${sets.join(', ')} WHERE id = ? AND mentor_id = ?`, [...params, id, req.user.id]);
    return res.json({ message: "Availability slot updated successfully" });
  }

  // Student booking. availability has no student column, so the meeting row is
  // what records who booked the slot. FOR UPDATE stops double booking.
  const project = await acceptedProjectOf(req.user.id);
  const meetingDate = await withTransaction(async (tx) => {
    const [slot] = await tx("SELECT * FROM availability WHERE id = ? FOR UPDATE", [id]);
    if (!slot) throw new HttpError(404, "Slot not found");
    if (slot.status !== 'free') throw new HttpError(409, "Slot already booked by someone else");

    const date = slot.slot_date;
    if (new Date(`${date}T${slot.start_time}`) <= new Date()) throw new HttpError(409, "This slot is already over");
    await requireCanBook(tx, req.user.id, project, slot.mentor_id, date);
    await tx("UPDATE availability SET status = 'booked' WHERE id = ?", [id]);
    await tx(
      `INSERT INTO meetings (student_id, mentor_id, meeting_date, meeting_time, location, topic, status)
       VALUES (?, ?, ?, ?, ?, 'Mentor meeting', 'scheduled')`,
      [req.user.id, slot.mentor_id, date, slot.start_time, slot.location]
    );
    return date;
  });
  res.json({ message: "Slot booked successfully", meeting_date: meetingDate });
}));

// Delete availability slot
router.delete('/:id', authenticateToken, authorizeRole(['mentor']), asyncHandler(async (req, res) => {
  const result = await query(
    "DELETE FROM availability WHERE id = ? AND mentor_id = ? AND status = 'free'",
    [req.params.id, req.user.id]
  );
  if (result.affectedRows === 0) {
    const [slot] = await query("SELECT id FROM availability WHERE id = ? AND mentor_id = ?", [req.params.id, req.user.id]);
    if (slot) throw new HttpError(409, "This slot is booked. Cancel the meeting first.");
    throw new HttpError(404, "Slot not found or access denied");
  }
  res.json({ message: "Availability slot deleted successfully" });
}));

export default router;
