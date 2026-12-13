// A group is the student who sent a project plus everyone who accepted an invitation

// SQL condition: this student is in the group of project p. Takes the users.id twice.
export const IN_GROUP = `(p.student_id = ? OR EXISTS (
  SELECT 1 FROM project_members g WHERE g.project_id = p.id AND g.student_id = ? AND g.status = 'accepted'))`;

// SQL condition: this student is in the same group as the one who booked meeting mt. Takes the users.id twice.
export const SHARES_MEETING = `EXISTS (
  SELECT 1 FROM projects p WHERE p.mentor_id = mt.mentor_id AND p.status IN ('active', 'completed') AND ${IN_GROUP}
    AND (p.student_id = mt.student_id OR EXISTS (
      SELECT 1 FROM project_members b WHERE b.project_id = p.id AND b.student_id = mt.student_id AND b.status = 'accepted')))`;

// SQL column: the names of everyone meeting mt is for (null once the project is closed)
export const MEETING_GROUP = `(
  SELECT GROUP_CONCAT(COALESCE(ps.studentname, pu.user_name) ORDER BY pu.id SEPARATOR ', ')
  FROM projects p
  JOIN users pu ON pu.id = p.student_id OR pu.id IN (
    SELECT g.student_id FROM project_members g WHERE g.project_id = p.id AND g.status = 'accepted')
  LEFT JOIN aiml_students ps ON ps.Email = pu.email
  WHERE p.mentor_id = mt.mentor_id AND p.status = 'active' AND (p.student_id = mt.student_id OR EXISTS (
    SELECT 1 FROM project_members b WHERE b.project_id = p.id AND b.student_id = mt.student_id AND b.status = 'accepted'))
) AS group_names`;

// SQL column: the invited and accepted classmates of project p as a list (null if none)
export const GROUP_MEMBERS = `(
  SELECT JSON_ARRAYAGG(JSON_OBJECT('student_id', g.student_id, 'name', COALESCE(gs.studentname, gu.user_name),
    'registrationno', gs.registerationno, 'status', g.status))
  FROM project_members g JOIN users gu ON gu.id = g.student_id LEFT JOIN aiml_students gs ON gs.Email = gu.email
  WHERE g.project_id = p.id) AS members`;

// The project this student works on now, their own or a classmate's
export const openProjectOf = async (run, studentId) => {
  const [project] = await run(
    `SELECT p.* FROM projects p JOIN users mu ON mu.id = p.mentor_id AND mu.role = 'mentor'
     WHERE p.status IN ('pending', 'active') AND ${IN_GROUP}
     ORDER BY p.status = 'active' DESC, p.id DESC LIMIT 1`,
    [studentId, studentId]
  );
  return project;
};

// users.id of everyone in the group
export const groupIds = async (run, project) => {
  const members = await run("SELECT student_id FROM project_members WHERE project_id = ? AND status = 'accepted'", [project.id]);
  return [project.student_id, ...members.map((m) => m.student_id)];
};

// Before a student is archived or deleted: the others in their group keep the project
export const leaveGroups = async (tx, studentId) => {
  await tx(
    `DELETE g FROM project_members g JOIN projects p ON p.id = g.project_id
     WHERE g.student_id = ? AND p.status IN ('pending', 'active')`,
    [studentId]
  );
  const shared = await tx(
    `SELECT p.id, MIN(g.student_id) AS next FROM projects p JOIN project_members g ON g.project_id = p.id AND g.status = 'accepted'
     WHERE p.student_id = ? AND p.status = 'active' GROUP BY p.id`,
    [studentId]
  );
  for (const { id, next } of shared) {
    await tx("DELETE FROM project_members WHERE project_id = ? AND student_id = ?", [id, next]);
    await tx("UPDATE projects SET student_id = ? WHERE id = ?", [next, id]);
  }
};
