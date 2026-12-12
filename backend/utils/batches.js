import { HttpError } from "./helpers.js";
import { ARCHIVED } from "./semester.js";
import { BATCH_DELETE_MONTH, BATCH_KEEP_YEARS, DEGREE_YEARS } from "./limits.js";

// A registration number starts with the joining year: 23FE10CAI00123 joined in
// 2023 and passes in 2027. NULL if the number doesn't look like that.
const PASSING_YEAR = `IF(TRIM(s.registerationno) REGEXP '^[0-9]{2}[A-Za-z]{2}',
  2000 + LEFT(TRIM(s.registerationno), 2) + ${DEGREE_YEARS}, NULL)`;

// The first day a batch may be deleted, e.g. 2028-07-01 for those who pass in 2027
const deletableFrom = (year) => `${year + BATCH_KEEP_YEARS}-${String(BATCH_DELETE_MONTH).padStart(2, "0")}-01`;

const today = () => {
  const now = new Date();
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
};

// One row per passing year; year is null for students without one
export const listBatches = async (run) => {
  const rows = await run(
    `SELECT year, COUNT(*) AS students, CAST(SUM(archived) AS SIGNED) AS archived,
       CAST(SUM(IF(archived, reports, 0)) AS SIGNED) AS reports
     FROM (
       SELECT ${PASSING_YEAR} AS year, COALESCE(TRIM(s.semester) = ?, 0) AS archived, COUNT(r.id) AS reports
       FROM aiml_students s
       LEFT JOIN users u ON u.email = s.Email AND u.role = 'student'
       LEFT JOIN reports r ON r.student_id = u.id
       GROUP BY s.sno, s.registerationno, s.semester
     ) AS people
     GROUP BY year ORDER BY year`,
    [ARCHIVED]
  );
  return rows.map((row) => {
    const from = row.year === null ? null : deletableFrom(Number(row.year));
    return { ...row, deletable_from: from, can_delete: from !== null && today() >= from && row.archived > 0 };
  });
};

// Deletes the archived students of one batch with everything that belongs to them.
// `expected` holds the numbers the coordinator confirmed. Returns the report files.
export const deleteBatch = async (tx, year, expected) => {
  await tx("SELECT sno FROM aiml_students FOR UPDATE");
  const batch = (await listBatches(tx)).find((b) => b.year !== null && Number(b.year) === year);
  if (!batch) throw new HttpError(404, "Batch not found");
  if (!batch.can_delete) throw new HttpError(409, `This batch can be deleted from ${batch.deletable_from}, once its students are archived`);
  if (batch.archived !== expected.students || batch.reports !== expected.reports) {
    throw new HttpError(409, "This batch has changed in the meantime. Reload the page and check again.");
  }

  const people = await tx(
    `SELECT s.sno, u.id FROM aiml_students s LEFT JOIN users u ON u.email = s.Email AND u.role = 'student'
     WHERE ${PASSING_YEAR} = ? AND TRIM(s.semester) = ?`,
    [year, ARCHIVED]
  );
  const userIds = people.map((p) => p.id).filter(Boolean);
  let files = [];
  if (userIds.length > 0) {
    // A report shared with a student who stays goes to that student
    await tx(
      `UPDATE reports r JOIN (
         SELECT report_id, MIN(student_id) AS keeper FROM report_signatures WHERE student_id NOT IN (?) GROUP BY report_id
       ) AS k ON k.report_id = r.id SET r.student_id = k.keeper WHERE r.student_id IN (?)`,
      [userIds, userIds]
    );
    files = await tx("SELECT file_path FROM reports WHERE student_id IN (?) AND file_path IS NOT NULL", [userIds]);
    await tx("DELETE FROM users WHERE id IN (?)", [userIds]); // foreign keys remove the rest
  }
  await tx("DELETE FROM aiml_students WHERE sno IN (?)", [people.map((p) => p.sno)]);
  return { students: people.length, files: files.map((f) => f.file_path) };
};
