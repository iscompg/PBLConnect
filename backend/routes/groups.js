// groups.js
// Students invite classmates to their project
import express from "express";
import { query, withTransaction } from "../db.js";
import { authenticateToken, authorizeRole } from "../middleware/auth.js";
import { asyncHandler, HttpError } from "../utils/helpers.js";
import { groupIds, openProjectOf } from "../utils/groups.js";
import { MAX_GROUP } from "../utils/limits.js";
import { requireNoCurrentProject } from "../utils/projectRules.js";
import { joinMentor, joinStudent, MENTOR_DETAILS, STUDENT_NAME } from "../utils/people.js";

const router = express.Router();
router.use(authenticateToken, authorizeRole(["student"]));

// Always the first step, so changes to one group happen one after the other
const lockOpenProject = async (tx, projectId) => {
  const [project] = await tx("SELECT * FROM projects WHERE id = ? FOR UPDATE", [projectId]);
  if (!project || !["pending", "active"].includes(project.status)) throw new HttpError(404, "This project is closed");
  return project;
};

// Invitations this student can still answer
router.get("/invitations", asyncHandler(async (req, res) => {
  res.json(await query(
    `SELECT p.id AS project_id, p.title, p.description, ${STUDENT_NAME}, ${MENTOR_DETAILS}
     FROM project_members g JOIN projects p ON p.id = g.project_id AND p.status IN ('pending', 'active')
     ${joinStudent("p.student_id")} ${joinMentor("p.mentor_id")}
     WHERE g.student_id = ? AND g.status = 'invited' ORDER BY g.created_at`,
    [req.user.id]
  ));
}));

// Invite a classmate by registration number or email
router.post("/invitations", asyncHandler(async (req, res) => {
  const who = String(req.body.student ?? "").trim();
  if (!who) throw new HttpError(400, "Enter a registration number or email");
  const own = await openProjectOf(query, req.user.id);
  if (!own || own.student_id !== req.user.id) throw new HttpError(404, "Submit a project first, then invite your group");

  const name = await withTransaction(async (tx) => {
    const project = await lockOpenProject(tx, own.id);
    const found = await tx(
      `SELECT u.id, s.studentname, TRIM(s.semester) AS semester FROM aiml_students s JOIN users u ON u.email = s.Email AND u.role = 'student'
       WHERE s.Email = ? OR TRIM(s.registerationno) = ?`,
      [who, who]
    );
    if (found.length !== 1) throw new HttpError(404, "No student found with this registration number or email");
    const [classmate] = found;
    const [me] = await tx("SELECT TRIM(s.semester) AS semester FROM aiml_students s JOIN users u ON u.email = s.Email WHERE u.id = ?", [req.user.id]);
    if (classmate.id === req.user.id) throw new HttpError(400, "You are already in the group");
    if (classmate.semester !== me?.semester) throw new HttpError(409, "You can only invite students from your own semester");

    const members = await tx("SELECT student_id FROM project_members WHERE project_id = ?", [project.id]);
    if (members.some((m) => m.student_id === classmate.id)) throw new HttpError(409, `${classmate.studentname} is already invited`);
    if (members.length + 1 >= MAX_GROUP) throw new HttpError(409, `A group can have at most ${MAX_GROUP} students`);
    if (await openProjectOf(tx, classmate.id)) throw new HttpError(409, `${classmate.studentname} already has a project this semester`);
    await tx("INSERT INTO project_members (project_id, student_id) VALUES (?, ?)", [project.id, classmate.id]);
    return classmate.studentname;
  });
  res.status(201).json({ message: `${name} was invited` });
}));

// Join the group
router.post("/invitations/:projectId/accept", asyncHandler(async (req, res) => {
  await withTransaction(async (tx) => {
    const project = await lockOpenProject(tx, req.params.projectId);
    await requireNoCurrentProject(tx, req.user.id);
    const result = await tx(
      "UPDATE project_members SET status = 'accepted' WHERE project_id = ? AND student_id = ? AND status = 'invited'",
      [project.id, req.user.id]
    );
    if (result.affectedRows === 0) throw new HttpError(404, "Invitation not found");
  });
  res.json({ message: "You joined the group" });
}));

// Decline, leave, or remove someone from your own project. Students who are
// named on a report of this semester stay in the group.
router.delete("/:projectId/members/:studentId", asyncHandler(async (req, res) => {
  const studentId = Number(req.params.studentId);
  await withTransaction(async (tx) => {
    const project = await lockOpenProject(tx, req.params.projectId);
    if (studentId !== req.user.id && project.student_id !== req.user.id) throw new HttpError(404, "Group not found");
    if ((await groupIds(tx, project)).includes(studentId)) {
      const [report] = await tx(
        `SELECT r.id FROM report_signatures g JOIN reports r ON r.id = g.report_id
         JOIN users u ON u.id = g.student_id JOIN aiml_students s ON s.Email = u.email
         WHERE g.student_id = ? AND r.semester = TRIM(s.semester) LIMIT 1`,
        [studentId]
      );
      if (report) throw new HttpError(409, "The group can't change after a report was submitted. Ask the coordinator for help.");
    }
    const result = await tx("DELETE FROM project_members WHERE project_id = ? AND student_id = ?", [project.id, studentId]);
    if (result.affectedRows === 0) throw new HttpError(404, "This student is not in the group");
  });
  res.json({ message: "The group was updated" });
}));

export default router;
