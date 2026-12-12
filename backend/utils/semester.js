// PBL runs from semester III to VI. After that a student's records are archived.
export const PBL_SEMESTERS = ["III", "IV", "V", "VI"];
export const ARCHIVED = "Completed"; // stored in aiml_students.semester

const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII"];
const NEXT = [...PBL_SEMESTERS.slice(1), ARCHIVED];

// Accepts 5, "5", "V", "Sem 5", "5th" or "Semester V". Returns null if it isn't a PBL semester.
export const toSemester = (value) => {
  const text = String(value ?? "").toUpperCase().replace(/SEMESTER|SEM|[^A-Z0-9]/g, "");
  const digit = /^([1-8])(ST|ND|RD|TH)?$/.exec(text);
  const roman = digit ? ROMAN[digit[1] - 1] : text;
  return PBL_SEMESTERS.includes(roman) ? roman : null;
};

// How many students are in each semester, e.g. [{ semester: "V", students: 542 }]
export const semesterCounts = (run) =>
  run(
    `SELECT semester, COUNT(*) AS students
     FROM (SELECT TRIM(semester) AS semester FROM aiml_students) AS s
     GROUP BY semester ORDER BY FIELD(semester, ?), semester`,
    [[...PBL_SEMESTERS, ARCHIVED]]
  );

// Completes accepted projects and rejects waiting ones, of one student or of everyone
export const closeProjects = async (tx, studentUserId = null) => {
  const whose = studentUserId === null ? "" : "AND student_id = ?";
  const { affectedRows: completed } = await tx(`UPDATE projects SET status = 'completed' WHERE status = 'active' ${whose}`, [studentUserId]);
  const { affectedRows: closed } = await tx(`UPDATE projects SET status = 'rejected' WHERE status = 'pending' ${whose}`, [studentUserId]);
  await tx(`UPDATE mentor_requests SET status = 'rejected' WHERE status = 'pending' ${whose}`, [studentUserId]);
  return { completed, closed };
};

// Moves every student up one semester, archives those who finished VI and closes
// the old semester's projects. Archived and unknown values stay as they are.
export const startNewSemester = async (tx) => {
  const [{ archived }] = await tx(
    "SELECT COUNT(*) AS archived FROM aiml_students WHERE TRIM(semester) = ?",
    [PBL_SEMESTERS.at(-1)]
  );
  const { affectedRows } = await tx(
    "UPDATE aiml_students SET semester = ELT(FIELD(TRIM(semester), ?), ?) WHERE TRIM(semester) IN (?)",
    [PBL_SEMESTERS, NEXT, PBL_SEMESTERS]
  );
  return { promoted: affectedRows - archived, archived, ...(await closeProjects(tx)) };
};
