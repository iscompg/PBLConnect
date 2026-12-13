// "Weekly progress report 3" or "Final report"
export const reportLabel = ({ type, week }) => {
  if (type === "progress" && week) return `Weekly progress report ${week}`;
  return `${type[0].toUpperCase()}${type.slice(1)}${type === "report" ? "" : " report"}`;
};

// The report file contains the signatures of the students and the mentor. The
// mentor confirms this with "yes" or "no" (null: not answered yet). After a yes,
// the HOD signs final reports on the website.
export const mentorAnswer = (r) => (r.mentor_signed_at ? "yes" : r.mentor_signed_by ? "no" : null);
export const waitsForMentor = (r) => !mentorAnswer(r) && Boolean(r.mentor_id) && !r.hod_signed_at;
export const needsHod = (r) => r.type === "final";
export const waitsForHod = (r) => needsHod(r) && !r.hod_signed_at && Boolean(r.mentor_signed_at || !r.mentor_id);
