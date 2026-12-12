import { HttpError } from "./helpers.js";
import { MAX_PROJECTS } from "./limits.js";

// A student has one project per semester. A rejected one can be replaced, and
// starting a new semester closes the old ones (see semester.js).
export const requireNoCurrentProject = async (tx, studentId) => {
  // Locks the student, so submitting twice at once cannot create two
  await tx("SELECT id FROM users WHERE id = ? FOR UPDATE", [studentId]);
  const [project] = await tx(
    `SELECT p.title FROM projects p
     JOIN users u ON u.id = p.mentor_id AND u.role = 'mentor'
     WHERE p.student_id = ? AND p.status IN ('pending', 'active') LIMIT 1`,
    [studentId]
  );
  if (project) {
    throw new HttpError(409, `You already submitted a project this semester: ${project.title}`);
  }
};

// Call inside a transaction after changing a project. If the project is active:
// a student has one mentor, and a mentor has at most MAX_PROJECTS projects.
// Throwing rolls the change back.
export const enforceActiveProjectRules = async (tx, projectId) => {
  const [project] = await tx("SELECT student_id, mentor_id, status FROM projects WHERE id = ? FOR UPDATE", [projectId]);
  if (project?.status !== "active") return;
  const { student_id, mentor_id } = project;

  // Accepting two projects at once must not get past the checks below
  await tx("SELECT id FROM users WHERE id IN (?, ?) ORDER BY id FOR UPDATE", [student_id, mentor_id]);

  const [other] = await tx(
    `SELECT p.id FROM projects p JOIN users u ON u.id = p.mentor_id AND u.role = 'mentor'
     WHERE p.student_id = ? AND p.mentor_id <> ? AND p.status = 'active' LIMIT 1`,
    [student_id, mentor_id]
  );
  if (other) throw new HttpError(409, "This student already has a mentor");

  const [{ total }] = await tx(
    "SELECT COUNT(*) AS total FROM projects WHERE mentor_id = ? AND status = 'active'",
    [mentor_id]
  );
  if (total > MAX_PROJECTS) {
    throw new HttpError(409, `A mentor can take at most ${MAX_PROJECTS} projects`);
  }

  // The student now has their mentor, so close what is waiting with others
  await tx(
    "UPDATE projects SET status = 'rejected' WHERE student_id = ? AND mentor_id <> ? AND status = 'pending'",
    [student_id, mentor_id]
  );
  await tx(
    "UPDATE mentor_requests SET status = 'rejected' WHERE student_id = ? AND mentor_id <> ? AND status = 'pending'",
    [student_id, mentor_id]
  );
};
