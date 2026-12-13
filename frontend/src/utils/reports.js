// "Weekly progress report 3" or "Final report"
export const reportLabel = ({ type, week }) => {
  if (type === "progress" && week) return `Weekly progress report ${week}`;
  return `${type[0].toUpperCase()}${type.slice(1)}${type === "report" ? "" : " report"}`;
};

// Students and the mentor sign on paper before the upload. The HOD signs final reports on the website.
export const needsHod = (r) => r.type === "final";
export const waitsForHod = (r) => needsHod(r) && !r.hod_signed_at;
