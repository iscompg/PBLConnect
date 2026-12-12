// reports.js
import express from "express";
import multer from "multer";
import path from "path";
import { randomUUID } from "crypto";
import { mkdirSync } from "fs";
import { unlink } from "fs/promises";
import { fileURLToPath } from "url";
import { query } from "../db.js";
import { authenticateToken, authorizeRole } from "../middleware/auth.js";
import {
  asyncHandler, HttpError, requireOwnMentorId, requireStudentAccess, requireOneOf,
} from "../utils/helpers.js";
import { joinStudent, joinMentor, STUDENT_DETAILS, MENTOR_DETAILS } from "../utils/people.js";

const router = express.Router();

// Absolute path, so uploads work whichever folder the server is started from
const BACKEND_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const UPLOAD_DIR = path.join(BACKEND_DIR, "uploads");
mkdirSync(UPLOAD_DIR, { recursive: true });

const ALLOWED_EXTENSIONS = [".pdf", ".doc", ".docx"]; // same list as the upload form
// reports.type enum, see migrations/001_reports_type.sql
const REPORT_TYPES = ["report", "presentation", "other", "progress", "weekly", "monthly", "final"];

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

const removeFile = (filePath) =>
  unlink(filePath).catch((err) => console.error("Could not delete file:", err.message));

// Reports a mentor may see: those assigned to them, plus unassigned ones from
// students whose project they have accepted. Takes the mentor's users.id twice.
const MENTOR_CAN_SEE = `(r.mentor_id = ? OR (r.mentor_id IS NULL AND EXISTS (
  SELECT 1 FROM projects p
  WHERE p.student_id = r.student_id AND p.mentor_id = ? AND p.status IN ('active', 'completed'))))`;

const SELECT_REPORTS = `SELECT r.*, ${STUDENT_DETAILS}, ${MENTOR_DETAILS}
  FROM reports r ${joinStudent("r.student_id")} ${joinMentor("r.mentor_id")}`;

// SQL condition limiting reports to what this user may access
const accessFor = ({ id, role }) => {
  if (role === "coordinator") return { clause: "TRUE", params: [] };
  if (role === "mentor") return { clause: MENTOR_CAN_SEE, params: [id, id] };
  return { clause: "r.student_id = ?", params: [id] };
};

// Upload report. The dashboard uses /upload, api/resources.js uses /
router.post(["/upload", "/"], authenticateToken, authorizeRole(["student"]), upload.single("report"), asyncHandler(async (req, res) => {
  if (!req.file) throw new HttpError(400, "No file uploaded");

  try {
    const { title, description, type = "report" } = req.body;
    requireOneOf(type, REPORT_TYPES, "type");

    // Assign the report to the mentor who accepted the student's project
    const [project] = await query(
      `SELECT mentor_id FROM projects WHERE student_id = ? AND status IN ('active', 'completed')
       ORDER BY status = 'active' DESC, updated_at DESC LIMIT 1`,
      [req.user.id]
    );

    const result = await query(
      `INSERT INTO reports (student_id, mentor_id, title, description, type, file_path, status)
       VALUES (?, ?, ?, ?, ?, ?, 'submitted')`,
      [
        req.user.id,
        project?.mentor_id ?? null,
        title || req.file.originalname,
        description || null,
        type,
        `uploads/${req.file.filename}`,
      ]
    );
    res.json({ message: "Report uploaded successfully", id: result.insertId });
  } catch (err) {
    await removeFile(req.file.path); // don't keep a file that has no report
    throw err;
  }
}));

// Get reports for student
router.get("/student/:studentId", authenticateToken, asyncHandler(async (req, res) => {
  const studentId = requireStudentAccess(req);
  const access = accessFor(req.user);
  res.json(await query(
    `${SELECT_REPORTS} WHERE r.student_id = ? AND ${access.clause} ORDER BY r.submitted_at DESC`,
    [studentId, ...access.params]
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
  res.download(path.join(UPLOAD_DIR, path.basename(report.file_path)), name, (err) => {
    if (!err) return;
    next(err.code === "ENOENT" ? new HttpError(404, "Report file not found") : err);
  });
}));

// Update report status (for mentors/coordinators)
router.put("/:id", authenticateToken, authorizeRole(["mentor", "coordinator"]), asyncHandler(async (req, res) => {
  const { status, feedback } = req.body;
  requireOneOf(status, ["submitted", "reviewed"], "status");

  const access = accessFor(req.user);
  const result = await query(
    `UPDATE reports r
     SET r.status = ?, r.feedback = COALESCE(?, r.feedback), r.reviewed_at = IF(? = 'reviewed', NOW(), NULL)
     WHERE r.id = ? AND ${access.clause}`,
    [status, feedback ?? null, status, req.params.id, ...access.params]
  );
  if (result.affectedRows === 0) throw new HttpError(404, "Report not found or access denied");
  res.json({ message: "Report updated successfully" });
}));

// Delete report: students can remove one not reviewed yet, coordinators any
router.delete("/:id", authenticateToken, authorizeRole(["student", "coordinator"]), asyncHandler(async (req, res) => {
  const isStudent = req.user.role === "student";
  const condition = isStudent ? "AND student_id = ? AND status = 'submitted'" : "";
  const params = isStudent ? [req.params.id, req.user.id] : [req.params.id];

  const [report] = await query(`SELECT file_path FROM reports WHERE id = ? ${condition}`, params);
  const result = await query(`DELETE FROM reports WHERE id = ? ${condition}`, params);
  if (result.affectedRows === 0) throw new HttpError(404, "Report not found or already reviewed");

  if (report?.file_path) await removeFile(path.join(UPLOAD_DIR, path.basename(report.file_path)));
  res.json({ message: "Report deleted successfully" });
}));

export default router;
