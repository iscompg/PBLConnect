import express from 'express';
import { query, withTransaction } from '../db.js';
import { authenticateToken, authorizeRole } from '../middleware/auth.js';
import { asyncHandler, HttpError, mentorUserIdFromSno, buildUpdate, requireOneOf } from '../utils/helpers.js';

const router = express.Router();

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const TIME = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;

const validateTimes = (start, end) => {
  if (!TIME.test(start) || !TIME.test(end)) {
    throw new HttpError(400, "start_time and end_time must be in HH:MM format");
  }
  if (start.slice(0, 5) >= end.slice(0, 5)) {
    throw new HttpError(400, "end_time must be after start_time");
  }
};

// Next date (YYYY-MM-DD) on which a weekly slot takes place. If the slot is
// today but has already started, that is next week.
const nextDateFor = (day, startTime) => {
  const now = new Date();
  const [hours, minutes] = startTime.split(':').map(Number);
  const jsDay = (DAYS.indexOf(day) + 1) % 7; // JS weeks start on Sunday = 0
  const date = new Date(
    now.getFullYear(), now.getMonth(),
    now.getDate() + ((jsDay - now.getDay() + 7) % 7), hours, minutes
  );
  if (date <= now) date.setDate(date.getDate() + 7);
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

// Get availability slots for a mentor (mentorId is the mentor's sno)
router.get('/mentor/:mentorId', authenticateToken, asyncHandler(async (req, res) => {
  const mentorUserId = await mentorUserIdFromSno(req.params.mentorId);
  res.json(await query(
    "SELECT * FROM availability WHERE mentor_id = ? ORDER BY day, start_time",
    [mentorUserId]
  ));
}));

// Create new availability slot
router.post('/', authenticateToken, authorizeRole(['mentor']), asyncHandler(async (req, res) => {
  const { day, start_time, end_time, location } = req.body;
  if (!day || !start_time || !end_time) {
    throw new HttpError(400, "Day, start_time, and end_time are required");
  }
  requireOneOf(day, DAYS, "day");
  validateTimes(start_time, end_time);

  const result = await query(
    "INSERT INTO availability (mentor_id, day, start_time, end_time, location, status) VALUES (?, ?, ?, ?, ?, 'free')",
    [req.user.id, day, start_time, end_time, location || null]
  );
  res.status(201).json({ id: result.insertId, message: "Availability slot created successfully" });
}));

// Update a slot (mentor) or book it (student)
router.put('/:id', authenticateToken, authorizeRole(['mentor', 'student']), asyncHandler(async (req, res) => {
  const { id } = req.params;

  if (req.user.role === 'mentor') {
    const [slot] = await query("SELECT * FROM availability WHERE id = ? AND mentor_id = ?", [id, req.user.id]);
    if (!slot) throw new HttpError(404, "Slot not found or access denied");

    const { sets, params } = buildUpdate(req.body, ['day', 'start_time', 'end_time', 'location', 'status']);
    if (sets.length === 0) throw new HttpError(400, "No fields to update");
    const updated = { ...slot, ...req.body };
    requireOneOf(updated.day, DAYS, "day");
    requireOneOf(updated.status, ['free', 'booked'], "status");
    validateTimes(updated.start_time, updated.end_time);

    await query(`UPDATE availability SET ${sets.join(', ')} WHERE id = ? AND mentor_id = ?`, [...params, id, req.user.id]);
    return res.json({ message: "Availability slot updated successfully" });
  }

  // Student booking. availability has no student column, so the meeting row is
  // what records who booked the slot. FOR UPDATE stops double booking.
  const meetingDate = await withTransaction(async (tx) => {
    const [slot] = await tx("SELECT * FROM availability WHERE id = ? FOR UPDATE", [id]);
    if (!slot) throw new HttpError(404, "Slot not found");
    if (slot.status !== 'free') throw new HttpError(409, "Slot already booked by someone else");

    const date = nextDateFor(slot.day, slot.start_time);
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
  const result = await query("DELETE FROM availability WHERE id = ? AND mentor_id = ?", [req.params.id, req.user.id]);
  if (result.affectedRows === 0) throw new HttpError(404, "Slot not found or access denied");
  res.json({ message: "Availability slot deleted successfully" });
}));

export default router;
