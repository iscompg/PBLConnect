import { HttpError } from "./helpers.js";
import { leaveGroups } from "./groups.js";
import { ARCHIVED, PBL_SEMESTERS, closeProjects, toSemester } from "./semester.js";

// Students and mentors each have a row in `users` (for logging in) and one in
// their own table (for the details), linked by email.
export const KINDS = {
  students: {
    role: "student",
    table: "aiml_students",
    nameColumn: "studentname",
    ownColumn: "student_id",
    columns: ["registerationno", "studentname", "semester", "section", "batch", "programcode", "Email", "mobileno", "gender"],
  },
  mentors: {
    role: "mentor",
    table: "aiml_mentors",
    nameColumn: "facultyname",
    ownColumn: "mentor_id",
    columns: ["facultyname", "mujid", "designation", "specialization", "Email", "mobileno"],
  },
};

// Cleans one person's details. Returns { person } or { problem }.
export const checkPerson = (kind, input, { allowArchived = false } = {}) => {
  const { columns, nameColumn } = KINDS[kind];
  const person = {};
  for (const column of columns) person[column] = String(input[column] ?? "").trim() || null;

  if (!person[nameColumn]) return { problem: "Name is missing" };
  if (person[nameColumn].length > 100) return { problem: "Name is too long" };
  if (!person.Email) return { problem: "Email is missing" };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(person.Email) || person.Email.length > 100) {
    return { problem: `"${person.Email}" is not a valid email` };
  }
  if (person.mobileno) {
    const digits = person.mobileno.replace(/[\s()+-]/g, "");
    if (!/^\d{7,15}$/.test(digits)) return { problem: `"${person.mobileno}" is not a valid mobile number` };
    person.mobileno = digits;
  }
  if (kind === "students") {
    const semester = allowArchived && person.semester === ARCHIVED ? ARCHIVED : toSemester(person.semester);
    if (!semester) {
      return { problem: `Semester must be ${PBL_SEMESTERS.join(", ")}${person.semester ? `, not "${person.semester}"` : ""}` };
    }
    person.semester = semester;
  }
  return { person };
};

// Emails (lower case) that already have an account. Locks the rows, so two
// coordinators can't add the same person at once.
export const existingEmails = async (tx) => {
  const rows = await tx("SELECT email FROM users FOR UPDATE");
  return new Set(rows.map((r) => r.email.trim().toLowerCase()));
};

// Adds people who are not registered yet: they activate their own account
export const addPeople = async (tx, kind, people) => {
  if (people.length === 0) return;
  const { role, table, nameColumn, columns } = KINDS[kind];
  const [{ last }] = await tx(`SELECT COALESCE(MAX(sno), 0) AS last FROM ${table} FOR UPDATE`);
  await tx("INSERT INTO users (user_name, email, role, is_activated) VALUES ?", [
    people.map((p) => [p[nameColumn], p.Email, role, 0]),
  ]);
  await tx(`INSERT INTO ${table} (sno, ${columns.join(", ")}) VALUES ?`, [
    people.map((p, i) => [last + 1 + i, ...columns.map((c) => p[c])]),
  ]);
};

// The person's details and their users.id (null if they have no login)
export const findPerson = async (run, kind, sno) => {
  const { role, table } = KINDS[kind];
  const [person] = await run(
    `SELECT d.*, u.id AS user_id FROM ${table} d LEFT JOIN users u ON u.email = d.Email AND u.role = ? WHERE d.sno = ?`,
    [role, sno]
  );
  if (!person) throw new HttpError(404, `${role === "mentor" ? "Mentor" : "Student"} not found`);
  return person;
};

export const updatePerson = async (tx, kind, sno, person) => {
  const { table, nameColumn } = KINDS[kind];
  // Only mentors themselves change their specializations
  const columns = KINDS[kind].columns.filter((c) => c !== "specialization");
  const old = await findPerson(tx, kind, sno);
  if (person.Email.toLowerCase() !== old.Email.trim().toLowerCase() && (await existingEmails(tx)).has(person.Email.toLowerCase())) {
    throw new HttpError(409, "Another account already uses this email");
  }
  await tx(`UPDATE ${table} SET ${columns.map((c) => `${c} = ?`).join(", ")} WHERE sno = ?`, [...columns.map((c) => person[c]), sno]);
  if (old.user_id) {
    await tx("UPDATE users SET email = ?, user_name = ? WHERE id = ?", [person.Email, person[nameColumn], old.user_id]);
    // Archiving one student gives their mentor room, unless a group goes on without them
    if (person.semester === ARCHIVED && old.semester !== ARCHIVED) {
      await leaveGroups(tx, old.user_id);
      await closeProjects(tx, old.user_id);
    }
  }
};

// What would be deleted together with a person
export const usageOf = async (run, kind, sno) => {
  const { user_id } = await findPerson(run, kind, sno);
  const { ownColumn } = KINDS[kind];
  // For a student this includes the reports they are named on as a group member
  const signed = kind === "students" ? "OR id IN (SELECT report_id FROM report_signatures WHERE student_id = ?)" : "";
  const [counts] = await run(
    `SELECT
       (SELECT COUNT(*) FROM projects WHERE ${ownColumn} = ?) AS projects,
       (SELECT COUNT(*) FROM projects WHERE ${ownColumn} = ? AND status IN ('active', 'pending')) AS open_projects,
       (SELECT COUNT(*) FROM meetings WHERE ${ownColumn} = ?) AS meetings,
       (SELECT COUNT(*) FROM reports WHERE ${ownColumn} = ? ${signed}) AS reports`,
    Array(signed ? 5 : 4).fill(user_id)
  );
  return counts;
};

// Deletes a person. Foreign keys remove their projects, requests, meetings and
// slots. A student with reports is never deleted here, only archived.
export const deletePerson = async (tx, kind, sno) => {
  const { table } = KINDS[kind];
  const { user_id } = await findPerson(tx, kind, sno);
  if (user_id) {
    await tx("SELECT id FROM users WHERE id = ? FOR UPDATE", [user_id]); // no new reports meanwhile
    const usage = await usageOf(tx, kind, sno);
    if (kind === "mentors" && usage.open_projects > 0) {
      throw new HttpError(409, "This mentor still has projects. Give those projects another mentor first.");
    }
    if (kind === "students") {
      if (usage.reports > 0) {
        throw new HttpError(409, "This student has reports, which must be kept. Choose Edit and set the semester to Archived instead.");
      }
      // Open the slots this student had booked
      await tx(
        `UPDATE availability a JOIN meetings mt ON mt.mentor_id = a.mentor_id AND mt.meeting_time = a.start_time
           AND DAYNAME(mt.meeting_date) = a.day AND mt.status = 'scheduled'
         SET a.status = 'free' WHERE mt.student_id = ?`,
        [user_id]
      );
    }
    if (kind === "students") await leaveGroups(tx, user_id);
    await tx("DELETE FROM users WHERE id = ?", [user_id]);
  }
  await tx(`DELETE FROM ${table} WHERE sno = ?`, [sno]);
};
