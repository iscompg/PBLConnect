import { query } from "../db.js";
import { HttpError } from "./helpers.js";

// Monday of the week a 'YYYY-MM-DD' date falls in
const weekOf = (date) => {
  const day = new Date(`${date}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7));
  return day.toISOString().slice(0, 10);
};

// Returns a function telling whether a student may still book on a date:
// students get one meeting per week (Monday to Sunday).
export const weeklyLimit = async (run, studentId) => {
  const meetings = await run(
    "SELECT meeting_date FROM meetings WHERE student_id = ? AND status <> 'cancelled' AND meeting_date IS NOT NULL",
    [studentId]
  );
  const usedWeeks = new Set(meetings.map((m) => weekOf(m.meeting_date)));
  return (date) => !usedWeeks.has(weekOf(date));
};

export const requireFreeWeek = async (tx, studentId, date) => {
  // Locks the student, so two bookings at once cannot both pass
  await tx("SELECT id FROM users WHERE id = ? FOR UPDATE", [studentId]);
  const canBook = await weeklyLimit(tx, studentId);
  if (!canBook(date)) throw new HttpError(409, "You can only book one meeting per week");
};

// Slots repeat weekly and have no link to the meeting that booked them, so the
// two are matched on mentor, weekday and start time. A mentor's slots cannot
// overlap, which keeps this unambiguous.
const SAME_SLOT = `mt.mentor_id = a.mentor_id AND mt.meeting_time = a.start_time
  AND DAYNAME(mt.meeting_date) = a.day AND mt.status = 'scheduled'`;
const NOT_OVER = "TIMESTAMP(mt.meeting_date, a.end_time) > NOW()";

// The upcoming meeting that occupies a slot
export const UPCOMING_MEETING = `${SAME_SLOT} AND ${NOT_OVER}`;

// Opens slots again for the next week once their meeting is over
export const releaseFinishedSlots = () =>
  query(
    `UPDATE availability a SET a.status = 'free'
     WHERE a.status = 'booked'
       AND EXISTS (SELECT 1 FROM meetings mt WHERE ${SAME_SLOT})
       AND NOT EXISTS (SELECT 1 FROM meetings mt WHERE ${UPCOMING_MEETING})`
  );

// Opens the slot of a meeting that is being cancelled or deleted.
// Must run while the meeting is still 'scheduled'.
export const releaseSlotOf = (tx, meetingId) =>
  tx(
    `UPDATE availability a JOIN meetings mt ON ${UPCOMING_MEETING}
     SET a.status = 'free' WHERE mt.id = ?`,
    [meetingId]
  );
