// Same values as backend/utils/semester.js
export const PBL_SEMESTERS = ["III", "IV", "V", "VI"];
export const ARCHIVED = "Completed";

// Is it time to start the new semester? `semesters` comes from GET /coordinator/semester
export const countIn = (semesters, name) => semesters.counts.find((s) => s.semester === name)?.students || 0;
export const isSemesterDue = (semesters) => semesters.now.some((move) => countIn(semesters, move.from) > 0);

export const semesterLabel = (semester) =>
  semester === ARCHIVED ? "Archived" : `Semester ${semester || "not set"}`;
