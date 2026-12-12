import express from 'express';
import { query, withTransaction } from '../db.js';
import { authenticateToken, authorizeRole } from '../middleware/auth.js';
import {
  asyncHandler, HttpError, mentorUserIdFromSno, requireOwnMentorId,
  requireStudentAccess, buildUpdate, requireOneOf,
} from '../utils/helpers.js';

const router = express.Router();

const STATUSES = ['pending', 'active', 'completed', 'rejected'];
const DETAILS = ['title', 'description', 'domain', 'objectives', 'timeline', 'resources'];

// Get all projects (coordinator only)
router.get('/', authenticateToken, authorizeRole(['coordinator']), asyncHandler(async (req, res) => {
  res.json(await query("SELECT * FROM projects ORDER BY created_at DESC"));
}));

// Get projects by mentor (mentorId is the mentor's sno)
router.get('/mentor/:mentorId', authenticateToken, asyncHandler(async (req, res) => {
  const mentorUserId = await requireOwnMentorId(req);
  res.json(await query("SELECT * FROM projects WHERE mentor_id = ? ORDER BY created_at DESC", [mentorUserId]));
}));

// Get projects by student (a mentor only sees the ones sent to them)
router.get('/student/:studentId', authenticateToken, asyncHandler(async (req, res) => {
  const studentId = requireStudentAccess(req);
  const isMentor = req.user.role === 'mentor';
  res.json(await query(
    `SELECT * FROM projects WHERE student_id = ? ${isMentor ? "AND mentor_id = ?" : ""} ORDER BY created_at DESC`,
    isMentor ? [studentId, req.user.id] : [studentId]
  ));
}));

// Create new project (mentor_id is the mentor's sno)
router.post('/', authenticateToken, authorizeRole(['student']), asyncHandler(async (req, res) => {
  const { title, description, domain, objectives, timeline, resources, mentor_id } = req.body;
  if (!title || !mentor_id) throw new HttpError(400, "Title and mentor_id are required");

  const mentorUserId = await mentorUserIdFromSno(mentor_id);
  const result = await query(
    `INSERT INTO projects (student_id, mentor_id, title, description, domain, objectives, timeline, resources, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending')`,
    [req.user.id, mentorUserId, title, description || null, domain || null, objectives || null, timeline || null, resources || null]
  );
  res.status(201).json({ id: result.insertId, message: "Project created successfully" });
}));

// Update project. Mentors set the status, students edit the details of their
// own project, coordinators can do both. mentor_id in the body is a sno.
router.put('/:id', authenticateToken, asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { status, mentor_id } = req.body;
  const { id: userId, role } = req.user;

  const fields = {
    mentor: ['status'],
    student: DETAILS,
    coordinator: [...DETAILS, 'status'],
  }[role];
  if (!fields) throw new HttpError(403, "Insufficient permissions");

  const { sets, params } = buildUpdate(req.body, fields);
  if (fields.includes('status') && status !== undefined) requireOneOf(status, STATUSES, "status");
  if (req.body.title !== undefined && !req.body.title && role !== 'mentor') {
    throw new HttpError(400, "Title cannot be empty");
  }

  if (role !== 'mentor' && mentor_id !== undefined) {
    const mentorUserId = await mentorUserIdFromSno(mentor_id);
    if (role === 'student') {
      // A new mentor has to approve the project again. This must come before
      // mentor_id, because MySQL applies SET assignments left to right.
      sets.push("status = IF(mentor_id = ?, status, 'pending')");
      params.push(mentorUserId);
    }
    sets.push("mentor_id = ?");
    params.push(mentorUserId);
  }
  if (sets.length === 0) throw new HttpError(400, "No fields to update");

  const owner = { mentor: "AND mentor_id = ?", student: "AND student_id = ?", coordinator: "" }[role];

  await withTransaction(async (tx) => {
    const result = await tx(
      `UPDATE projects SET ${sets.join(', ')}, updated_at = NOW() WHERE id = ? ${owner}`,
      owner ? [...params, id, userId] : [...params, id]
    );
    if (result.affectedRows === 0) throw new HttpError(404, "Project not found or access denied");

    // The dashboard answers the project, not the mentor request that was sent
    // with it, so answer that request too. Older requests have no project_id.
    if (role !== 'student' && (status === 'active' || status === 'rejected')) {
      await tx(
        `UPDATE mentor_requests r
         JOIN projects p ON p.student_id = r.student_id AND p.mentor_id = r.mentor_id
           AND (r.project_id = p.id OR (r.project_id IS NULL AND r.project_title = p.title))
         SET r.status = ?
         WHERE p.id = ? AND r.status = 'pending'`,
        [status === 'active' ? 'accepted' : 'rejected', id]
      );
    }
  });
  res.json({ message: "Project updated successfully" });
}));

// Delete project
router.delete('/:id', authenticateToken, authorizeRole(['student', 'coordinator']), asyncHandler(async (req, res) => {
  const isStudent = req.user.role === 'student';
  const result = await query(
    `DELETE FROM projects WHERE id = ? ${isStudent ? "AND student_id = ?" : ""}`,
    isStudent ? [req.params.id, req.user.id] : [req.params.id]
  );
  if (result.affectedRows === 0) throw new HttpError(404, "Project not found or access denied");
  res.json({ message: "Project deleted successfully" });
}));

export default router;
