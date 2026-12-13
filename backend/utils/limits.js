export const MAX_PROJECTS = 7; // active projects per mentor and student semester
export const MAX_MEETINGS = 7; // booked meetings per mentor, student semester and week; free slots are not limited
export const MAX_GROUP = 3; // students per project, including the one who sends it

// Reports per project and semester, besides one final report
export const PROGRESS_REPORTS = 8;
export const FINAL_REPORT_DAYS = 14; // from the day the mentor opens final reports

// A mentor's free time is divided into meetings of this many minutes
export const SLOT_MINUTES = [20, 15]; // the first one is the default

// Slots must be within university hours
export const OPENS = "09:00";
export const CLOSES = "18:00";

// Meetings take place from Monday to Friday
export const WORKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];

// Old batches: a student passes DEGREE_YEARS after joining. The coordinator may
// delete the batch BATCH_KEEP_YEARS later, from the 1st of this month (7 = July).
export const DEGREE_YEARS = 4;
export const BATCH_KEEP_YEARS = 1;
export const BATCH_DELETE_MONTH = 7;
