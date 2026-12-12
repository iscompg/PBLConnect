// "Weekly progress report 3" or "Final report"
export const reportLabel = ({ type, week }) => {
  if (type === "progress" && week) return `Weekly progress report ${week}`;
  return `${type[0].toUpperCase()}${type.slice(1)}${type === "report" ? "" : " report"}`;
};

// Signing order: all students, then the mentor, then (final reports only) the HOD
export const needsHod = (r) => r.type === "final";
export const waitsForStudents = (r) => !r.mentor_signed_at && !r.hod_signed_at && r.students_missing > 0;
export const waitsForMentor = (r) => !r.mentor_signed_at && !r.has_no_mentor && !waitsForStudents(r);
export const waitsForHod = (r) =>
  needsHod(r) && !r.hod_signed_at && !waitsForStudents(r) && Boolean(r.mentor_signed_at || r.has_no_mentor);
export const isFullySigned = (r) => Boolean(needsHod(r) ? r.hod_signed_at : r.mentor_signed_at);

// Has this student been asked to sign, but not done so yet?
export const waitsForStudent = (r, studentId) =>
  (r.student_signatures || []).some((s) => s.student_id === Number(studentId) && !s.signed_at);
