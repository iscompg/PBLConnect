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
import { PBL_SEMESTERS, semesterOf } from "../utils/semester.js";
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

// The students named on a report: { student_id, name, signed_at }
const STUDENT_SIGNATURES = `(SELECT JSON_ARRAYAGG(JSON_OBJECT('student_id', g.student_id, 'name', g.student_name,
    'signed_at', DATE_FORMAT(g.signed_at, '%Y-%m-%dT%H:%i:%s')))
  FROM report_signatures g WHERE g.report_id = r.id)`;

// Reports a student uploaded or is named on. Takes the users.id twice.
const STUDENT_CAN_SEE = `(r.student_id = ? OR EXISTS (
  SELECT 1 FROM report_signatures g WHERE g.report_id = r.id AND g.student_id = ?))`;

// The project a report belongs to: the newest one its student had at that time
const PROJECT_OF_REPORT = `(SELECT p.id FROM projects p
  WHERE p.status IN ('active', 'completed') AND (p.student_id = r.student_id OR EXISTS (
    SELECT 1 FROM project_members g WHERE g.project_id = p.id AND g.student_id = r.student_id AND g.status = 'accepted'))
  ORDER BY p.created_at <= r.submitted_at DESC, p.created_at DESC, p.id DESC LIMIT 1)`;

// A report is archived once its student has moved on to another semester
const SELECT_REPORTS = `SELECT r.*, ${STUDENT_DETAILS}, ${MENTOR_DETAILS},
    COALESCE(r.semester <> TRIM(st.semester), 0) AS is_archived,
    ${STUDENT_SIGNATURES} AS student_signatures,
    rp.id AS project_id, rp.title AS project_title
  FROM reports r LEFT JOIN projects rp ON rp.id = ${PROJECT_OF_REPORT} ${joinStudent("r.student_id")} ${joinMentor("r.mentor_id")}`;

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

// Upload a report that already contains the signatures of the group and the
// mentor. The mentor is then asked to confirm it, see PUT /:id/check.
// The dashboard uses /upload, api/resources.js uses /
router.post(["/upload", "/"], authenticateToken, authorizeRole(["student"]), upload.single("report"), asyncHandler(async (req, res) => {
  if (!req.file) throw new HttpError(400, "No file uploaded");

  try {
    const { title, description, type = "progress", week: chosenWeek } = req.body;
    requireOneOf(type, REPORT_TYPES, "type");
    const { problem, project, semester } = await uploadContext(req.user.id);
    if (problem) throw new HttpError(409, problem);

    const { id, replaced } = await withTransaction(async (tx) => {
      // Locks the project, so two group members can't hand in the same week
      const [current] = await tx("SELECT * FROM projects WHERE id = ? AND status = 'active' FOR UPDATE", [project.id]);
      if (!current) throw new HttpError(409, "This project is closed");
      const plan = await reportPlan(tx, current, semester);
      if (type === "final" && plan.final_done) throw new HttpError(409, "Your final report is already submitted");
      if (type === "final" && plan.next_week !== null) {
        throw new HttpError(409, `Submit all ${plan.total} progress reports before the final report`);
      }
      if (type === "final" && !plan.can_final) throw new HttpError(409, "Your mentor is not accepting final reports at the moment");
      if (type === "progress" && plan.next_week === null) throw new HttpError(409, `All ${plan.total} progress reports are already submitted`);
      // A classmate may have uploaded the same report in the meantime
      if (type === "progress" && chosenWeek && Number(chosenWeek) !== plan.next_week) {
        throw new HttpError(409, `Your group has already submitted this report. The next one is weekly progress report ${plan.next_week}.`);
      }
      const week = type === "progress" ? plan.next_week : null;

      // This upload replaces the one the mentor did not accept
      const replaced = plan.refused.filter((r) => r.type === type && r.week === week);
      if (replaced.length > 0) {
        const { affectedRows } = await tx(
          "DELETE FROM reports WHERE id IN (?) AND mentor_signed_at IS NULL", [replaced.map((r) => r.id)]
        );
        if (affectedRows < replaced.length) throw new HttpError(409, "Your mentor has just confirmed this report");
      }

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
      // The names stay with the report, even if an account is removed later
      await tx(
        `INSERT INTO report_signatures (report_id, student_id, student_name, signed_at)
         SELECT ?, u.id, COALESCE(s.studentname, u.user_name), NOW()
         FROM users u LEFT JOIN aiml_students s ON s.Email = u.email WHERE u.id IN (?)`,
        [result.insertId, plan.group]
      );
      return { id: result.insertId, replaced };
    });
    for (const { file_path } of replaced) if (file_path) await removeUpload(file_path);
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
  const [report] = await query(`SELECT r.* FROM reports r WHERE r.id = ? AND ${access.clause}`, [id, ...access.params]);
  if (!report) throw new HttpError(404, "Report not found or access denied");
  return report;
};

// The mentor confirms that they checked a report with the group and that their
// signature is in the file, or says that it isn't. After a no, the group can
// upload the report again. A no is stored as mentor_signed_by without a date.
router.put("/:id/check", authenticateToken, authorizeRole(["mentor"]), asyncHandler(async (req, res) => {
  const { signed } = req.body;
  if (typeof signed !== "boolean") throw new HttpError(400, "signed must be true or false");
  const report = await findReport(req.params.id, accessFor(req.user));
  const [mentor] = await query(
    "SELECT COALESCE(m.facultyname, u.user_name) AS name FROM users u LEFT JOIN aiml_mentors m ON m.Email = u.email WHERE u.id = ?",
    [req.user.id]
  );
  if (!mentor) throw new HttpError(404, "Account not found");
  const result = await query(
    "UPDATE reports SET mentor_id = ?, mentor_signed_by = ?, mentor_signed_at = IF(?, NOW(), NULL) WHERE id = ? AND hod_signed_at IS NULL",
    [req.user.id, mentor.name, signed, report.id]
  );
  if (result.affectedRows === 0) throw new HttpError(409, "The HOD has signed this report, so it can't be changed");
  res.json({ message: signed ? "Report confirmed" : "The group can now upload this report again" });
}));

// The HOD (coordinator) signs a final report after the mentor has confirmed it,
// or if its mentor is no longer in the system. The name comes from the
// signed-in account and is saved with the report, so it stays when there is a new HOD.
router.post("/:id/sign", authenticateToken, authorizeRole(["coordinator"]), asyncHandler(async (req, res) => {
  const report = await findReport(req.params.id, accessFor(req.user));
  if (report.type !== "final") throw new HttpError(409, "The HOD only signs final reports");
  if (!report.mentor_signed_at && report.mentor_id) throw new HttpError(409, "The mentor has to confirm this report first");

  const [signer] = await query("SELECT user_name AS name FROM users WHERE id = ?", [req.user.id]);
  if (!signer) throw new HttpError(404, "Account not found");
  const result = await query(
    "UPDATE reports SET hod_signed_by = ?, hod_signed_at = NOW() WHERE id = ? AND hod_signed_at IS NULL AND (mentor_signed_at IS NOT NULL OR mentor_id IS NULL)",
    [signer.name, report.id]
  );
  if (result.affectedRows === 0) throw new HttpError(409, "This report is already signed, or the mentor has changed their answer");
  res.json({ message: `Signed by ${signer.name}` });
}));

// Update report status (for mentors/coordinators), until the HOD has signed
router.put("/:id", authenticateToken, authorizeRole(["mentor", "coordinator"]), asyncHandler(async (req, res) => {
  const { status, feedback } = req.body;
  requireOneOf(status, ["submitted", "reviewed"], "status");

  const access = accessFor(req.user);
  const result = await query(
    `UPDATE reports r
     SET r.status = ?, r.feedback = COALESCE(?, r.feedback), r.reviewed_at = IF(? = 'reviewed', NOW(), NULL)
     WHERE r.id = ? AND r.hod_signed_at IS NULL AND ${access.clause}`,
    [status, feedback ?? null, status, req.params.id, ...access.params]
  );
  if (result.affectedRows === 0) {
    await findReport(req.params.id, access); // 404 if it isn't theirs
    throw new HttpError(409, "The HOD has signed this report, so it can't be changed");
  }
  res.json({ message: "Report updated successfully" });
}));

// Delete report: students can remove one of this semester that the mentor has
// not confirmed or reviewed yet, for example a wrong file. Reports signed by
// the HOD always stay.
router.delete("/:id", authenticateToken, authorizeRole(["student", "coordinator"]), asyncHandler(async (req, res) => {
  const isStudent = req.user.role === "student";
  const condition = `AND hod_signed_at IS NULL
    ${isStudent ? `AND student_id = ? AND status = 'submitted' AND mentor_signed_at IS NULL AND semester = ${semesterOf("student_id")}` : ""}`;
  const params = isStudent ? [req.params.id, req.user.id] : [req.params.id];

  const [report] = await query(`SELECT file_path FROM reports WHERE id = ? ${condition}`, params);
  const result = await query(`DELETE FROM reports WHERE id = ? ${condition}`, params);
  if (result.affectedRows === 0) throw new HttpError(404, "Report not found, or already reviewed or signed");

  if (report?.file_path) await removeUpload(report.file_path);
  res.json({ message: "Report deleted successfully" });
}));

export default router;
