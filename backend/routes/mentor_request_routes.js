// mentor_request_routes.js
import express from "express";
import { query, withTransaction } from "../db.js";
import { authenticateToken, authorizeRole } from "../middleware/auth.js";
import {
  asyncHandler, HttpError, mentorUserIdFromSno, requireOwnMentorId,
  requireStudentAccess, requireOneOf,
} from "../utils/helpers.js";
import { enforceActiveProjectRules } from "../utils/projectRules.js";

const router = express.Router();

// Create mentor request (mentor_id is the mentor's sno)
router.post("/", authenticateToken, authorizeRole(["student"]), asyncHandler(async (req, res) => {
  const { mentor_id, project_title, project_id, description, domain, time_required } = req.body;
  if (!mentor_id || !project_title) {
    throw new HttpError(400, "Mentor ID and project title are required");
  }
  const mentorUserId = await mentorUserIdFromSno(mentor_id);

  // Name and email come from the logged-in account, not from the request body
  const [student] = await query("SELECT studentname, Email FROM aiml_students WHERE Email = ?", [req.user.email]);
  if (!student) throw new HttpError(404, "Student not found");

  // Link the request to the student's project. The dashboard creates the project
  // just before this call and sends no project_id, so match it by title.
  const [project] = project_id
    ? await query(
        "SELECT id FROM projects WHERE id = ? AND student_id = ? AND mentor_id = ?",
        [project_id, req.user.id, mentorUserId]
      )
    : await query(
        "SELECT id FROM projects WHERE student_id = ? AND mentor_id = ? AND title = ? ORDER BY id DESC LIMIT 1",
        [req.user.id, mentorUserId, project_title]
      );
  if (project_id && !project) throw new HttpError(404, "Project not found");

  const result = await query(
    `INSERT INTO mentor_requests
       (student_id, mentor_id, project_id, project_title, student_name, student_email, description, domain, time_required, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')`,
    [req.user.id, mentorUserId, project?.id ?? null, project_title, student.studentname, student.Email,
      description || null, domain || null, time_required || null]
  );
  res.json({ message: "Request sent successfully", id: result.insertId });
}));

// Get mentor requests for a student (a mentor only sees those sent to them)
router.get("/student/:studentId", authenticateToken, asyncHandler(async (req, res) => {
  const studentId = requireStudentAccess(req);
  const isMentor = req.user.role === "mentor";
  res.json(await query(
    `SELECT * FROM mentor_requests WHERE student_id = ? ${isMentor ? "AND mentor_id = ?" : ""} ORDER BY created_at DESC`,
    isMentor ? [studentId, req.user.id] : [studentId]
  ));
}));

// Get mentor requests for a mentor (mentorId is the mentor's sno)
router.get("/mentor/:mentorId", authenticateToken, asyncHandler(async (req, res) => {
  const mentorUserId = await requireOwnMentorId(req);
  res.json(await query(
    "SELECT * FROM mentor_requests WHERE mentor_id = ? ORDER BY created_at DESC",
    [mentorUserId]
  ));
}));

// Update mentor request status
router.put("/:id", authenticateToken, authorizeRole(["mentor"]), asyncHandler(async (req, res) => {
  const { status } = req.body;
  requireOneOf(status, ["accepted", "rejected"], "status");

  await withTransaction(async (tx) => {
    const [request] = await tx(
      "SELECT project_id FROM mentor_requests WHERE id = ? AND mentor_id = ? FOR UPDATE",
      [req.params.id, req.user.id]
    );
    if (!request) throw new HttpError(404, "Request not found or access denied");

    await tx("UPDATE mentor_requests SET status = ? WHERE id = ?", [status, req.params.id]);
    // Answering the request also answers the project it was sent for
    if (request.project_id) {
      await tx(
        "UPDATE projects SET status = ? WHERE id = ? AND mentor_id = ? AND status = 'pending'",
        [status === "accepted" ? "active" : "rejected", request.project_id, req.user.id]
      );
      await enforceActiveProjectRules(tx, request.project_id);
    }
  });
  res.json({ message: "Request updated successfully" });
}));

// Delete mentor request: students can withdraw a pending one, coordinators any
router.delete("/:id", authenticateToken, authorizeRole(["student", "coordinator"]), asyncHandler(async (req, res) => {
  const isStudent = req.user.role === "student";
  const result = await query(
    `DELETE FROM mentor_requests WHERE id = ? ${isStudent ? "AND student_id = ? AND status = 'pending'" : ""}`,
    isStudent ? [req.params.id, req.user.id] : [req.params.id]
  );
  if (result.affectedRows === 0) throw new HttpError(404, "Request not found or already answered");
  res.json({ message: "Request deleted successfully" });
}));

export default router;
