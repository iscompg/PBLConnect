// Same values as backend/utils/semester.js
export const PBL_SEMESTERS = ["III", "IV", "V", "VI"];
export const ARCHIVED = "Completed";

export const semesterLabel = (semester) =>
  semester === ARCHIVED ? "Archived" : `Semester ${semester || "not set"}`;
