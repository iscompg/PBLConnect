import express from 'express';
import { query, withTransaction } from '../db.js';
import { authenticateToken, authorizeRole } from '../middleware/auth.js';
import { asyncHandler, HttpError, mentorUserIdFromSno, buildUpdate, requireOneOf } from '../utils/helpers.js';
import { MAX_SLOTS, SLOT_MINUTES, OPENS, CLOSES } from '../utils/limits.js';
import { joinStudent, STUDENT_NAME } from '../utils/people.js';
import { releaseFinishedSlots, requireFreeWeek, weeklyLimit, UPCOMING_MEETING } from '../utils/slots.js';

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
const requireNoOverlap = async (run, mentorId, { day, start_time, end_time }, ownId = 0) => {
  const [clash] = await run(
    `SELECT id FROM availability
     WHERE mentor_id = ? AND day = ? AND start_time < ? AND end_time > ? AND id <> ? LIMIT 1`,
    [mentorId, day, end_time, start_time, ownId]
  );
  if (clash) throw new HttpError(409, "You already have a slot at that time");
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
  await releaseFinishedSlots();

  // Only the mentor and coordinators may see who booked a slot
  const { id, role } = req.user;
  if (role === 'coordinator' || (role === 'mentor' && id === mentorUserId)) {
    return res.json(await query(
      `SELECT a.*, mt.id AS meeting_id, mt.meeting_date, ${STUDENT_NAME}
       FROM availability a
       LEFT JOIN meetings mt ON a.status = 'booked' AND ${UPCOMING_MEETING}
       ${joinStudent("mt.student_id")}
       WHERE a.mentor_id = ? ORDER BY a.day, a.start_time`,
      [mentorUserId]
    ));
  }
  const slots = await query(
    "SELECT * FROM availability WHERE mentor_id = ? ORDER BY day, start_time",
    [mentorUserId]
  );
  const canBook = role === 'student' ? await weeklyLimit(query, id) : () => false;
  res.json(slots.map((slot) => {
    const next_date = nextDateFor(slot.day, slot.start_time);
    return { ...slot, next_date, can_book: slot.status === 'free' && canBook(next_date) };
  }));
}));

// Add free time. It is divided into slots of slot_minutes (20 or 15).
router.post('/', authenticateToken, authorizeRole(['mentor']), asyncHandler(async (req, res) => {
  const { day, start_time, end_time, location, slot_minutes = SLOT_MINUTES[0] } = req.body;
  if (!day || !start_time || !end_time) {
    throw new HttpError(400, "Day, start_time, and end_time are required");
  }
  requireOneOf(day, DAYS, "day");
  validateTimes(start_time, end_time);
  const minutes = Number(slot_minutes);
  requireOneOf(minutes, SLOT_MINUTES, "slot_minutes");
  const parts = divide(start_time, end_time, minutes);
  if (parts.length === 0) throw new HttpError(400, `The time must be at least ${minutes} minutes long`);

  const result = await withTransaction(async (tx) => {
    // Locks the mentor, so two requests at once cannot exceed the limit
    await tx("SELECT id FROM users WHERE id = ? FOR UPDATE", [req.user.id]);
    const [{ total }] = await tx("SELECT COUNT(*) AS total FROM availability WHERE mentor_id = ?", [req.user.id]);
    if (total + parts.length > MAX_SLOTS) {
      throw new HttpError(
        409,
        `This would add ${parts.length} slot(s), but you have ${total} of at most ${MAX_SLOTS}. Choose a shorter time or remove a slot.`
      );
    }
    await requireNoOverlap(tx, req.user.id, { day, start_time, end_time });
    return tx(
      "INSERT INTO availability (mentor_id, day, start_time, end_time, location, status) VALUES ?",
      [parts.map(([from, to]) => [req.user.id, day, from, to, location || null, 'free'])]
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

    const { sets, params } = buildUpdate(req.body, ['day', 'start_time', 'end_time', 'location', 'status']);
    if (sets.length === 0) throw new HttpError(400, "No fields to update");
    const updated = { ...slot, ...req.body };
    requireOneOf(updated.day, DAYS, "day");
    requireOneOf(updated.status, ['free', 'booked'], "status");
    validateTimes(updated.start_time, updated.end_time);
    const moves = ['day', 'start_time', 'end_time', 'status'].some((f) => req.body[f] !== undefined);
    if (slot.status === 'booked' && moves) {
      throw new HttpError(409, "This slot is booked. Cancel the meeting first.");
    }
    await requireNoOverlap(query, req.user.id, updated, slot.id);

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
    await requireFreeWeek(tx, req.user.id, date);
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
  await releaseFinishedSlots();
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
