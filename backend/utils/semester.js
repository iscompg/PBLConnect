import { HttpError } from "./helpers.js";

// PBL runs from semester III to VI. After that a student's records are archived.
export const PBL_SEMESTERS = ["III", "IV", "V", "VI"];
export const ARCHIVED = "Completed"; // stored in aiml_students.semester

const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII"];

// Accepts 5, "5", "V", "Sem 5", "5th" or "Semester V". Returns null if it isn't a PBL semester.
export const toSemester = (value) => {
  const text = String(value ?? "").toUpperCase().replace(/SEMESTER|SEM|[^A-Z0-9]/g, "");
  const digit = /^([1-8])(ST|ND|RD|TH)?$/.exec(text);
  const roman = digit ? ROMAN[digit[1] - 1] : text;
  return PBL_SEMESTERS.includes(roman) ? roman : null;
};

// SQL value: the semester of a student (users.id column), e.g. 'V'
export const semesterOf = (column) => `(
  SELECT TRIM(ss.semester) FROM aiml_students ss JOIN users su ON su.email = ss.Email WHERE su.id = ${column} LIMIT 1)`;

// How many students are in each semester, e.g. [{ semester: "V", students: 542 }]
export const semesterCounts = (run) =>
  run(
    `SELECT semester, COUNT(*) AS students
     FROM (SELECT TRIM(semester) AS semester FROM aiml_students) AS s
     GROUP BY semester ORDER BY FIELD(semester, ?), semester`,
    [[...PBL_SEMESTERS, ARCHIVED]]
  );

// Semesters change twice a year: III and V end on 1 January, IV and VI on 1 July.
// Returns what can be moved now, and what moves on the next date.
export const semesterCalendar = (today = new Date()) => {
  const year = today.getFullYear();
  const january = [{ from: "III", to: "IV" }, { from: "V", to: "VI" }];
  const july = [{ from: "IV", to: "V" }, { from: "VI", to: ARCHIVED }];
  return today.getMonth() < 6
    ? { now: january, next: july, next_date: `${year}-07-01` }
    : { now: july, next: january, next_date: `${year + 1}-01-01` };
};

// Completes accepted projects and rejects waiting ones of these students (users.ids)
export const closeProjects = async (tx, studentIds) => {
  if (studentIds.length === 0) return { completed: 0, closed: 0 };
  const { affectedRows: completed } = await tx(
    "UPDATE projects SET status = 'completed' WHERE status = 'active' AND student_id IN (?)", [studentIds]
  );
  const { affectedRows: closed } = await tx(
    "UPDATE projects SET status = 'rejected' WHERE status = 'pending' AND student_id IN (?)", [studentIds]
  );
  await tx("UPDATE mentor_requests SET status = 'rejected' WHERE status = 'pending' AND student_id IN (?)", [studentIds]);
  return { completed, closed };
};

// Moves the students whose semester has ended and closes their projects.
// Everyone else stays as they are, so doing this twice changes nothing.
export const startNewSemester = async (tx, today = new Date()) => {
  const moves = semesterCalendar(today).now;
  const students = await tx(
    `SELECT s.sno, TRIM(s.semester) AS semester, u.id FROM aiml_students s
     LEFT JOIN users u ON u.email = s.Email AND u.role = 'student' WHERE TRIM(s.semester) IN (?)`,
    [moves.map((m) => m.from)]
  );
  if (students.length === 0) throw new HttpError(409, "No students have to change semester now");

  const projects = await closeProjects(tx, students.map((s) => s.id).filter(Boolean));
  for (const { from, to } of moves) {
    const snos = students.filter((s) => s.semester === from).map((s) => s.sno);
    if (snos.length > 0) await tx("UPDATE aiml_students SET semester = ? WHERE sno IN (?)", [to, snos]);
  }
  const archived = students.filter((s) => s.semester === PBL_SEMESTERS.at(-1)).length;
  return { promoted: students.length - archived, archived, ...projects };
};
