import { HttpError } from "./helpers.js";
import { groupIds, openProjectOf } from "./groups.js";
import { MAX_PROJECTS } from "./limits.js";
import { semesterOf } from "./semester.js";

// A student has one project per semester, their own or a classmate's. A rejected one can be replaced, and
// starting a new semester closes the old ones (see semester.js).
export const requireNoCurrentProject = async (tx, studentId) => {
  // Locks the student, so submitting twice at once cannot create two
  await tx("SELECT id FROM users WHERE id = ? FOR UPDATE", [studentId]);
  const project = await openProjectOf(tx, studentId);
  if (project) {
    throw new HttpError(409, `You already have a project this semester: ${project.title}`);
  }
};

// How many active projects a mentor has from the semester of this student
export const mentorProjects = async (run, mentorId, studentId) => {
  const [{ total }] = await run(
    `SELECT COUNT(*) AS total FROM projects p
     WHERE p.mentor_id = ? AND p.status = 'active' AND ${semesterOf("p.student_id")} <=> ${semesterOf("?")}`,
    [mentorId, studentId]
  );
  return total;
};

// Call inside a transaction after changing a project. If the project is active:
// a student has one mentor, and a mentor has at most MAX_PROJECTS projects
// from the same semester.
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

  // Matters when the coordinator opens an old project again
  const group = await groupIds(tx, { id: projectId, student_id });
  const [elsewhere] = await tx(
    `SELECT q.id FROM projects q LEFT JOIN project_members g ON g.project_id = q.id AND g.status = 'accepted'
     WHERE q.id <> ? AND q.status = 'active' AND (g.student_id IN (?) OR (q.student_id IN (?) AND q.student_id <> ?)) LIMIT 1`,
    [projectId, group, group, student_id]
  );
  if (elsewhere) throw new HttpError(409, "A student in this group already has another project");

  if (await mentorProjects(tx, mentor_id, student_id) > MAX_PROJECTS) {
    throw new HttpError(409, `A mentor can take at most ${MAX_PROJECTS} projects per semester`);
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
