import express from 'express';
import { query, withTransaction } from '../db.js';
import { authenticateToken, authorizeRole } from '../middleware/auth.js';
import {
  asyncHandler, HttpError, mentorUserIdFromSno, requireOwnMentorId,
  requireStudentAccess, buildUpdate, requireOneOf,
} from '../utils/helpers.js';
import { MAX_PROJECTS } from '../utils/limits.js';
import { joinStudent, joinMentor, STUDENT_DETAILS, MENTOR_DETAILS } from '../utils/people.js';
import { GROUP_MEMBERS, groupIds, IN_GROUP } from '../utils/groups.js';
import { semesterOf } from '../utils/semester.js';
import { requireNoCurrentProject, enforceActiveProjectRules, mentorProjects } from '../utils/projectRules.js';

const router = express.Router();

const STATUSES = ['pending', 'active', 'completed', 'rejected'];
const SELECT_PROJECTS = `SELECT p.*, ${STUDENT_DETAILS}, ${MENTOR_DETAILS}, ${GROUP_MEMBERS}
  FROM projects p ${joinStudent("p.student_id")} ${joinMentor("p.mentor_id")}`;
const DETAILS = ['title', 'description', 'domain', 'objectives', 'timeline', 'resources'];

// Get all projects (coordinator only)
router.get('/', authenticateToken, authorizeRole(['coordinator']), asyncHandler(async (req, res) => {
  res.json(await query("SELECT * FROM projects ORDER BY created_at DESC"));
}));

// Get projects by mentor (mentorId is the mentor's sno)
router.get('/mentor/:mentorId', authenticateToken, asyncHandler(async (req, res) => {
  const mentorUserId = await requireOwnMentorId(req);
  res.json(await query(`${SELECT_PROJECTS} WHERE p.mentor_id = ? ORDER BY p.created_at DESC`, [mentorUserId]));
}));

// Get projects by student, including those they joined (a mentor only sees the ones sent to them)
router.get('/student/:studentId', authenticateToken, asyncHandler(async (req, res) => {
  const studentId = requireStudentAccess(req);
  const isMentor = req.user.role === 'mentor';
  res.json(await query(
    `${SELECT_PROJECTS} WHERE ${IN_GROUP} ${isMentor ? "AND p.mentor_id = ?" : ""} ORDER BY p.created_at DESC`,
    isMentor ? [studentId, studentId, req.user.id] : [studentId, studentId]
  ));
}));

// Create new project (mentor_id is the mentor's sno)
router.post('/', authenticateToken, authorizeRole(['student']), asyncHandler(async (req, res) => {
  const { title, description, domain, objectives, timeline, resources, mentor_id } = req.body;
  if (!title || !mentor_id) throw new HttpError(400, "Title and mentor_id are required");

  const mentorUserId = await mentorUserIdFromSno(mentor_id);

  if (await mentorProjects(query, mentorUserId, req.user.id) >= MAX_PROJECTS) {
    throw new HttpError(409, `This mentor already has ${MAX_PROJECTS} projects from your semester. Please choose another mentor.`);
  }

  const result = await withTransaction(async (tx) => {
    await requireNoCurrentProject(tx, req.user.id);
    return tx(
      `INSERT INTO projects (student_id, mentor_id, title, description, domain, objectives, timeline, resources, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending')`,
      [req.user.id, mentorUserId, title, description || null, domain || null, objectives || null, timeline || null, resources || null]
    );
  });
  res.status(201).json({ id: result.insertId, message: "Project created successfully" });
}));

// Anyone in the group can add something to a submitted project. It is appended to the description with
// the date, so the mentor sees the original proposal and every addition.
router.post('/:id/updates', authenticateToken, authorizeRole(['student']), asyncHandler(async (req, res) => {
  const text = typeof req.body.text === 'string' ? req.body.text.trim() : "";
  if (!text) throw new HttpError(400, "Write what you want to add");
  if (text.length > 2000) throw new HttpError(400, "Please keep it under 2000 characters");

  const date = new Date().toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  const result = await query(
    `UPDATE projects p SET p.description = CONCAT_WS('\n\n', NULLIF(p.description, ''), ?), p.updated_at = NOW()
     WHERE p.id = ? AND ${IN_GROUP} AND p.status IN ('pending', 'active')`,
    [`Added on ${date}:\n${text}`, req.params.id, req.user.id, req.user.id]
  );
  if (result.affectedRows === 0) throw new HttpError(404, "Project not found or already closed");
  res.status(201).json({ message: "Sent to your mentor" });
}));

// Update project. Mentors set the status, students edit their own project until
// it is accepted, coordinators can do both. mentor_id in the body is a sno.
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
    sets.push("mentor_id = ?");
    params.push(mentorUserId);
  }
  if (sets.length === 0) throw new HttpError(400, "No fields to update");

  const owner = { mentor: "AND mentor_id = ?", student: "AND student_id = ? AND status = 'pending'", coordinator: "" }[role];

  await withTransaction(async (tx) => {
    const [before] = await tx("SELECT student_id, mentor_id FROM projects WHERE id = ? FOR UPDATE", [id]);
    const result = await tx(
      `UPDATE projects SET ${sets.join(', ')}, updated_at = NOW() WHERE id = ? ${owner}`,
      owner ? [...params, id, userId] : [...params, id]
    );
    if (result.affectedRows === 0) throw new HttpError(404, "Project not found or access denied");

    await enforceActiveProjectRules(tx, id);

    // The new mentor also gets this semester's reports. The name of the one who
    // signed them stays.
    if (role === 'coordinator' && mentor_id !== undefined) {
      await tx(
        `UPDATE reports SET mentor_id = (SELECT mentor_id FROM projects WHERE id = ?)
         WHERE student_id IN (?) AND mentor_id = ? AND semester = ${semesterOf("student_id")}`,
        [id, await groupIds(tx, { id, student_id: before.student_id }), before.mentor_id]
      );
    }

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

// Delete project: students can withdraw one that is still pending, unless a
// classmate has joined, because that would break up the group
router.delete('/:id', authenticateToken, authorizeRole(['student', 'coordinator']), asyncHandler(async (req, res) => {
  const isStudent = req.user.role === 'student';
  await withTransaction(async (tx) => {
    const [project] = await tx(
      `SELECT * FROM projects WHERE id = ? ${isStudent ? "AND student_id = ? AND status = 'pending'" : ""} FOR UPDATE`,
      isStudent ? [req.params.id, req.user.id] : [req.params.id]
    );
    if (!project) throw new HttpError(404, "Project not found or already answered");
    if (isStudent && (await groupIds(tx, project)).length > 1) {
      throw new HttpError(409, "Classmates have joined your group, so the project can't be withdrawn. Ask your mentor or the coordinator for help.");
    }
    // Also remove the request that was sent to the mentor with it
    await tx(
      `DELETE FROM mentor_requests WHERE status = 'pending' AND student_id = ? AND mentor_id = ?
         AND (project_id = ? OR (project_id IS NULL AND project_title = ?))`,
      [project.student_id, project.mentor_id, project.id, project.title]
    );
    await tx("DELETE FROM projects WHERE id = ?", [project.id]);
  });
  res.json({ message: "Project deleted successfully" });
}));

export default router;
