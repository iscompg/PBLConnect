import { query } from "../db.js";
import { groupIds, openProjectOf } from "./groups.js";
import { HttpError } from "./helpers.js";
import { MAX_MEETINGS, WORKDAYS } from "./limits.js";
import { semesterOf } from "./semester.js";

const addDays = (date, days) => {
  const day = new Date(`${date}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() + days);
  return day.toISOString().slice(0, 10);
};

// Days since Monday (Monday = 0) of a 'YYYY-MM-DD' date
const weekday = (date) => (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;

// Monday of the week a date falls in
const weekOf = (date) => addDays(date, -weekday(date));

export const dayName = (date) => WORKDAYS[weekday(date)];

export const requireWorkday = (date) => {
  if (!dayName(date)) throw new HttpError(400, "Meetings are only possible from Monday to Friday");
};

// Mentors give their free time for the current week only, on Saturday and
// Sunday for the week that starts on Monday
export const requireThisWeek = (date, startTime) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || isNaN(new Date(date)) || addDays(date, 0) !== date) {
    throw new HttpError(400, "slot_date must be a date in YYYY-MM-DD format");
  }
  requireWorkday(date);
  const pad = (n) => String(n).padStart(2, "0");
  const now = new Date();
  const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  if (`${date} ${startTime}` <= `${today} ${pad(now.getHours())}:${pad(now.getMinutes())}`) {
    throw new HttpError(400, "This time has already passed");
  }
  const monday = dayName(today) ? weekOf(today) : addDays(weekOf(today), 7);
  if (weekOf(date) !== monday) throw new HttpError(400, "You can only add free time for the current week");
};

// Returns a function telling whether a group (users.ids) may still book on a
// date: a group gets one meeting per week, whoever books it.
const weeklyLimit = async (run, studentIds) => {
  const meetings = await run(
    "SELECT meeting_date FROM meetings WHERE student_id IN (?) AND status <> 'cancelled' AND meeting_date IS NOT NULL",
    [studentIds]
  );
  const usedWeeks = new Set(meetings.map((m) => weekOf(m.meeting_date)));
  return (date) => !usedWeeks.has(weekOf(date));
};

// Returns a function telling whether a mentor already has MAX_MEETINGS with
// this student's semester in the week of a date. `exceptId` is a meeting that
// is being changed.
const mentorWeeks = async (run, mentorId, studentId, exceptId = 0, lock = "") => {
  const meetings = await run(
    `SELECT mt.meeting_date FROM meetings mt
     WHERE mt.mentor_id = ? AND mt.id <> ? AND mt.status <> 'cancelled' AND mt.meeting_date IS NOT NULL
       AND ${semesterOf("mt.student_id")} <=> ${semesterOf("?")} ${lock}`,
    [mentorId, exceptId, studentId]
  );
  const weeks = meetings.map((m) => weekOf(m.meeting_date));
  return (date) => weeks.filter((week) => week === weekOf(date)).length >= MAX_MEETINGS;
};

// Call inside a transaction
export const requireMentorHasTime = async (tx, mentorId, studentId, date, exceptId) => {
  // Locks the mentor, so two groups can't both get the last meeting
  await tx("SELECT id FROM users WHERE id = ? FOR UPDATE", [mentorId]);
  // FOR SHARE reads the latest meetings, not those from when the transaction began
  const isFull = await mentorWeeks(tx, mentorId, studentId, exceptId, "FOR SHARE");
  if (isFull(date)) {
    throw new HttpError(409, `This mentor already has ${MAX_MEETINGS} meetings with students of this semester in that week.`);
  }
};

// SQL condition: meeting mt takes place this week, or next week when today is
// Saturday or Sunday
export const THIS_WEEK = `mt.status <> 'cancelled'
  AND YEARWEEK(mt.meeting_date, 1) = YEARWEEK(CURDATE() + INTERVAL IF(WEEKDAY(CURDATE()) > 4, 2, 0) DAY, 1)`;

// Students only meet the mentor who accepted their project
export const acceptedProjectOf = async (studentId) => {
  const project = await openProjectOf(query, studentId);
  return project?.status === "active" ? project : null;
};

// For showing a mentor's slots to a student: can they book on a date, or is
// the only reason against it that the mentor is full in that week?
export const bookingCheck = async (studentId, mentorId) => {
  const project = await acceptedProjectOf(studentId);
  const isOwnMentor = project?.mentor_id === mentorId;
  const groupIsFree = isOwnMentor ? await weeklyLimit(query, await groupIds(query, project)) : () => false;
  const isFull = await mentorWeeks(query, mentorId, studentId);
  return (date) => ({ can_book: groupIsFree(date) && !isFull(date), week_full: groupIsFree(date) && isFull(date) });
};

// Call inside a transaction, before it has read anything without a lock. Look
// up `found` with acceptedProjectOf before the transaction: it needs a second
// connection, and many bookings at once would wait for each other forever.
export const requireCanBook = async (tx, studentId, found, mentorId, date) => {
  requireWorkday(date);
  // Locks the project, so two group members can't both book
  const [project] = await tx("SELECT * FROM projects WHERE id = ? AND status = 'active' FOR UPDATE", [found?.id ?? 0]);
  if (!project) throw new HttpError(409, "You can book a meeting once a mentor has accepted your project");
  if (project.mentor_id !== mentorId) throw new HttpError(409, "You can only book meetings with your own mentor");
  await requireMentorHasTime(tx, mentorId, studentId, date);
  const canBook = await weeklyLimit(tx, await groupIds(tx, project));
  if (!canBook(date)) throw new HttpError(409, "Your group can only book one meeting per week");
};

// SQL condition: meeting mt occupies slot a. They have no link, but a mentor's
// slots cannot overlap, so mentor, date and start time are enough.
export const SAME_SLOT = `mt.mentor_id = a.mentor_id AND mt.meeting_date = a.slot_date
  AND mt.meeting_time = a.start_time AND mt.status = 'scheduled'`;

// SQL condition: slot a has not started yet
export const NOT_STARTED = "TIMESTAMP(a.slot_date, a.start_time) > NOW()";

// Opens the slot of a meeting that is being cancelled, moved or deleted.
// Must run while the meeting is still 'scheduled' at its old time.
export const releaseSlotOf = (tx, meetingId) =>
  tx(`UPDATE availability a JOIN meetings mt ON ${SAME_SLOT} SET a.status = 'free' WHERE mt.id = ?`, [meetingId]);
