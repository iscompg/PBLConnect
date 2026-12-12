export const SEMESTERS = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII"];

const PROMOTABLE = SEMESTERS.slice(0, -1);

// How many students are in each semester, e.g. [{ semester: "V", students: 542 }]
export const semesterCounts = (run) =>
  run(
    `SELECT semester, COUNT(*) AS students
     FROM (SELECT TRIM(semester) AS semester FROM aiml_students) AS s
     GROUP BY semester ORDER BY FIELD(semester, ?), semester`,
    [SEMESTERS]
  );

// Moves every student up one semester and closes the old semester's projects.
// Students in the last semester, or with an unknown value, stay where they are.
export const startNewSemester = async (tx) => {
  const { affectedRows: promoted } = await tx(
    "UPDATE aiml_students SET semester = ELT(FIELD(TRIM(semester), ?), ?) WHERE TRIM(semester) IN (?)",
    [PROMOTABLE, SEMESTERS.slice(1), PROMOTABLE]
  );
  const { affectedRows: completed } = await tx("UPDATE projects SET status = 'completed' WHERE status = 'active'");
  const { affectedRows: closed } = await tx("UPDATE projects SET status = 'rejected' WHERE status = 'pending'");
  await tx("UPDATE mentor_requests SET status = 'rejected' WHERE status = 'pending'");
  return { promoted, completed, closed };
};
