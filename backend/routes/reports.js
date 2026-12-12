// reports.js
import express from "express";
import multer from "multer";
import path from "path";
import { randomUUID } from "crypto";
import { query, withTransaction } from "../db.js";
import { authenticateToken, authorizeRole } from "../middleware/auth.js";
import {
  asyncHandler, HttpError, requireOwnMentorId, requireStudentAccess, requireOneOf,
} from "../utils/helpers.js";
import { ARCHIVED, PBL_SEMESTERS } from "../utils/semester.js";
import { UPLOAD_DIR, uploadPath, removeUpload } from "../utils/uploads.js";
import { openProjectOf } from "../utils/groups.js";
import { reportPlan } from "../utils/reportPlan.js";
import { joinStudent, joinMentor, STUDENT_DETAILS, MENTOR_DETAILS } from "../utils/people.js";

const router = express.Router();

const ALLOWED_EXTENSIONS = [".pdf", ".doc", ".docx"]; // same list as the upload form
const REPORT_TYPES = ["progress", "final"]; // what can be uploaded; the column also allows older types

const extensionOf = (file) => path.extname(file.originalname).toLowerCase();

const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    filename: (req, file, cb) => cb(null, randomUUID() + extensionOf(file)),
  }),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (req, file, cb) =>
    ALLOWED_EXTENSIONS.includes(extensionOf(file))
      ? cb(null, true)
      : cb(new HttpError(400, "Only PDF, DOC and DOCX files are allowed")),
});

// Reports a mentor may see: those assigned to them, plus unassigned ones from
// students whose project they have accepted. Takes the mentor's users.id twice.
const MENTOR_CAN_SEE = `(r.mentor_id = ? OR (r.mentor_id IS NULL AND EXISTS (
  SELECT 1 FROM projects p
  WHERE p.student_id = r.student_id AND p.mentor_id = ? AND p.status IN ('active', 'completed'))))`;

// No mentor can sign this report, for example because the mentor was deleted
const HAS_NO_MENTOR = `(r.mentor_id IS NULL AND NOT EXISTS (
  SELECT 1 FROM projects p WHERE p.student_id = r.student_id AND p.status IN ('active', 'completed')))`;

// Students who still have to sign. Archived students can't log in, so they don't count.
const STUDENTS_MISSING = `(SELECT COUNT(*) FROM report_signatures g
  JOIN users gu ON gu.id = g.student_id JOIN aiml_students gs ON gs.Email = gu.email
  WHERE g.report_id = r.id AND g.signed_at IS NULL AND TRIM(gs.semester) <> '${ARCHIVED}')`;

// The students named on a report: { student_id, name, signed_at }
const STUDENT_SIGNATURES = `(SELECT JSON_ARRAYAGG(JSON_OBJECT('student_id', g.student_id, 'name', g.student_name,
    'signed_at', DATE_FORMAT(g.signed_at, '%Y-%m-%dT%H:%i:%s')))
  FROM report_signatures g WHERE g.report_id = r.id)`;

// Reports a student uploaded or is named on. Takes the users.id twice.
const STUDENT_CAN_SEE = `(r.student_id = ? OR EXISTS (
  SELECT 1 FROM report_signatures g WHERE g.report_id = r.id AND g.student_id = ?))`;

// A report is archived once its student has moved on to another semester
const SELECT_REPORTS = `SELECT r.*, ${STUDENT_DETAILS}, ${MENTOR_DETAILS},
    COALESCE(r.semester <> TRIM(st.semester), 0) AS is_archived,
    ${HAS_NO_MENTOR} AS has_no_mentor, ${STUDENTS_MISSING} AS students_missing, ${STUDENT_SIGNATURES} AS student_signatures
  FROM reports r ${joinStudent("r.student_id")} ${joinMentor("r.mentor_id")}`;

// SQL condition limiting reports to what this user may access
const accessFor = ({ id, role }) => {
  if (role === "coordinator") return { clause: "TRUE", params: [] };
  if (role === "mentor") return { clause: MENTOR_CAN_SEE, params: [id, id] };
  return { clause: STUDENT_CAN_SEE, params: [id, id] };
};

// The student's semester and open project, or the reason why they can't upload
const uploadContext = async (studentId) => {
  // The semester is saved with the report, because the student's own one changes
  const [student] = await query(
    "SELECT TRIM(s.semester) AS semester FROM users u JOIN aiml_students s ON s.Email = u.email WHERE u.id = ?",
    [studentId]
  );
  if (!PBL_SEMESTERS.includes(student?.semester)) return { problem: "Only students in semesters III to VI can upload reports" };
  const project = await openProjectOf(query, studentId);
  if (project?.status !== "active") return { problem: "You can upload reports once a mentor has accepted your project" };
  return { semester: student.semester, project };
};

// Which reports the student's group has handed in and may hand in next
router.get("/plan", authenticateToken, authorizeRole(["student"]), asyncHandler(async (req, res) => {
  const { problem, project, semester } = await uploadContext(req.user.id);
  res.json(problem ? { problem } : await reportPlan(query, project, semester));
}));

// Upload report. The dashboard uses /upload, api/resources.js uses /
router.post(["/upload", "/"], authenticateToken, authorizeRole(["student"]), upload.single("report"), asyncHandler(async (req, res) => {
  if (!req.file) throw new HttpError(400, "No file uploaded");

  try {
    const { title, description, type = "progress" } = req.body;
    requireOneOf(type, REPORT_TYPES, "type");
    const { problem, project, semester } = await uploadContext(req.user.id);
    if (problem) throw new HttpError(409, problem);

    const id = await withTransaction(async (tx) => {
      // Locks the project, so two group members can't hand in the same week
      const [current] = await tx("SELECT * FROM projects WHERE id = ? AND status = 'active' FOR UPDATE", [project.id]);
      if (!current) throw new HttpError(409, "This project is closed");
      const plan = await reportPlan(tx, current, semester);
      if (type === "final" && plan.final_done) throw new HttpError(409, "Your final report is already submitted");
      if (type === "progress" && plan.next_week === null) throw new HttpError(409, `All ${plan.total} progress reports are already submitted`);
      if (type === "progress" && !plan.can_progress) {
        throw new HttpError(409, `Progress reports must be a week apart. You can submit the next one from ${plan.next_day.split("-").reverse().join("/")}.`);
      }
      const week = type === "progress" ? plan.next_week : null;

      const result = await tx(
        `INSERT INTO reports (student_id, mentor_id, title, description, type, week, file_path, semester, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'submitted')`,
        [
          req.user.id,
          current.mentor_id,
          title?.trim() || (week ? `Weekly progress report ${week}` : "Final report"),
          description || null,
          type,
          week,
          `uploads/${req.file.filename}`,
          semester,
        ]
      );
      // Everyone in the group has to sign. Uploading counts as the uploader's signature.
      await tx(
        `INSERT INTO report_signatures (report_id, student_id, student_name, signed_at)
         SELECT ?, u.id, COALESCE(s.studentname, u.user_name), IF(u.id = ?, NOW(), NULL)
         FROM users u LEFT JOIN aiml_students s ON s.Email = u.email WHERE u.id IN (?)`,
        [result.insertId, req.user.id, plan.group]
      );
      return result.insertId;
    });
    res.json({ message: "Report uploaded successfully", id });
  } catch (err) {
    await removeUpload(req.file.filename); // don't keep a file that has no report
    throw err;
  }
}));

// Get reports for student
router.get("/student/:studentId", authenticateToken, asyncHandler(async (req, res) => {
  const studentId = requireStudentAccess(req);
  const access = accessFor(req.user);
  res.json(await query(
    `${SELECT_REPORTS} WHERE ${STUDENT_CAN_SEE} AND ${access.clause} ORDER BY r.submitted_at DESC, r.id DESC`,
    [studentId, studentId, ...access.params]
  ));
}));

// Get reports for a mentor (mentorId is the mentor's sno)
router.get("/mentor/:mentorId", authenticateToken, asyncHandler(async (req, res) => {
  const mentorUserId = await requireOwnMentorId(req);
  res.json(await query(
    `${SELECT_REPORTS} WHERE ${MENTOR_CAN_SEE} ORDER BY r.submitted_at DESC`,
    [mentorUserId, mentorUserId]
  ));
}));

// Get reports: a mentor gets their students' reports, a coordinator gets all
router.get("/", authenticateToken, authorizeRole(["mentor", "coordinator"]), asyncHandler(async (req, res) => {
  const access = accessFor(req.user);
  res.json(await query(
    `${SELECT_REPORTS} WHERE ${access.clause} ORDER BY r.submitted_at DESC`,
    access.params
  ));
}));

// Download the file of a report
router.get("/:id/file", authenticateToken, asyncHandler(async (req, res, next) => {
  const access = accessFor(req.user);
  const [report] = await query(
    `SELECT r.title, r.file_path FROM reports r WHERE r.id = ? AND ${access.clause}`,
    [req.params.id, ...access.params]
  );
  if (!report?.file_path) throw new HttpError(404, "Report file not found");

  const ext = path.extname(report.file_path);
  const name = report.title?.toLowerCase().endsWith(ext) ? report.title : `${report.title || "report"}${ext}`;
  res.download(uploadPath(report.file_path), name, (err) => {
    if (!err) return;
    next(err.code === "ENOENT" ? new HttpError(404, "Report file not found") : err);
  });
}));

const findReport = async (id, access) => {
  const [report] = await query(
    `SELECT r.*, ${HAS_NO_MENTOR} AS has_no_mentor, ${STUDENTS_MISSING} AS students_missing FROM reports r WHERE r.id = ? AND ${access.clause}`,
    [id, ...access.params]
  );
  if (!report) throw new HttpError(404, "Report not found or access denied");
  return report;
};

// Sign a report: first the students, then the mentor, and for a final report
// also the HOD (coordinator). The name comes
// from the signed-in account and a signature can't be changed afterwards.
router.post("/:id/sign", authenticateToken, authorizeRole(["student", "mentor", "coordinator"]), asyncHandler(async (req, res) => {
  const { id, role } = req.user;
  const report = await findReport(req.params.id, accessFor(req.user));
  const [signer] = await query(
    `SELECT COALESCE(m.facultyname, s.studentname, u.user_name) AS name FROM users u
     LEFT JOIN aiml_mentors m ON m.Email = u.email AND u.role = 'mentor'
     LEFT JOIN aiml_students s ON s.Email = u.email AND u.role = 'student' WHERE u.id = ?`,
    [id]
  );
  if (!signer) throw new HttpError(404, "Account not found");

  if (role === "coordinator" && report.type !== "final") throw new HttpError(409, "The HOD only signs final reports");
  if (role !== "student" && report.students_missing > 0) throw new HttpError(409, "All students of the group have to sign first");

  let result;
  if (role === "student") {
    result = await query(
      "UPDATE report_signatures SET signed_at = NOW(), student_name = ? WHERE report_id = ? AND student_id = ? AND signed_at IS NULL",
      [signer.name, report.id, id]
    );
  } else if (role === "mentor") {
    result = await query(
      `UPDATE reports SET mentor_signed_by = ?, mentor_signed_at = NOW(), mentor_id = ?,
         status = 'reviewed', reviewed_at = COALESCE(reviewed_at, NOW())
       WHERE id = ? AND mentor_signed_at IS NULL`,
      [signer.name, id, report.id]
    );
  } else {
    if (!report.mentor_signed_at && !report.has_no_mentor) throw new HttpError(409, "The mentor has to sign this report first");
    result = await query(
      "UPDATE reports SET hod_signed_by = ?, hod_signed_at = NOW() WHERE id = ? AND hod_signed_at IS NULL",
      [signer.name, report.id]
    );
  }
  if (result.affectedRows === 0) throw new HttpError(409, "This report is already signed");
  res.json({ message: `Signed by ${signer.name}` });
}));

// Update report status (for mentors/coordinators). Signed reports can't be changed.
router.put("/:id", authenticateToken, authorizeRole(["mentor", "coordinator"]), asyncHandler(async (req, res) => {
  const { status, feedback } = req.body;
  requireOneOf(status, ["submitted", "reviewed"], "status");

  const access = accessFor(req.user);
  const result = await query(
    `UPDATE reports r
     SET r.status = ?, r.feedback = COALESCE(?, r.feedback), r.reviewed_at = IF(? = 'reviewed', NOW(), NULL)
     WHERE r.id = ? AND r.mentor_signed_at IS NULL AND r.hod_signed_at IS NULL AND ${access.clause}`,
    [status, feedback ?? null, status, req.params.id, ...access.params]
  );
  if (result.affectedRows === 0) {
    await findReport(req.params.id, access); // 404 if it isn't theirs
    throw new HttpError(409, "This report is signed and can't be changed");
  }
  res.json({ message: "Report updated successfully" });
}));

// Delete report: students can remove one not reviewed yet. Signed reports always stay.
router.delete("/:id", authenticateToken, authorizeRole(["student", "coordinator"]), asyncHandler(async (req, res) => {
  const isStudent = req.user.role === "student";
  const condition = `AND mentor_signed_at IS NULL AND hod_signed_at IS NULL
    ${isStudent ? "AND student_id = ? AND status = 'submitted'" : ""}`;
  const params = isStudent ? [req.params.id, req.user.id] : [req.params.id];

  const [report] = await query(`SELECT file_path FROM reports WHERE id = ? ${condition}`, params);
  const result = await query(`DELETE FROM reports WHERE id = ? ${condition}`, params);
  if (result.affectedRows === 0) throw new HttpError(404, "Report not found, or already reviewed or signed");

  if (report?.file_path) await removeUpload(report.file_path);
  res.json({ message: "Report deleted successfully" });
}));

export default router;
