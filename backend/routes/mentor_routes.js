import express from "express";
import { query, withTransaction } from "../db.js";
import { authenticateToken, authorizeRole } from "../middleware/auth.js";
import { asyncHandler, HttpError } from "../utils/helpers.js";
import { MAX_MEETINGS, MAX_PROJECTS } from "../utils/limits.js";
import { PBL_SEMESTERS, semesterOf } from "../utils/semester.js";
import { THIS_WEEK } from "../utils/slots.js";

const router = express.Router();

const PUBLIC_COLUMNS = "sno, facultyname, designation, specialization, Email";

// Fetch mentor info
router.get("/me", authenticateToken, authorizeRole(["mentor"]), asyncHandler(async (req, res) => {
  const [mentor] = await query("SELECT * FROM aiml_mentors WHERE Email = ?", [req.user.email]);
  if (!mentor) throw new HttpError(404, "Mentor not found");
  res.json(mentor);
}));

// List mentors
router.get("/", authenticateToken, asyncHandler(async (req, res) => {
  res.json(await query(`SELECT ${PUBLIC_COLUMNS} FROM aiml_mentors`));
}));

// A mentor's specializations are stored in one column: "Machine Learning, Data Science"
const MAX_SPECIALIZATIONS = 20;
const splitList = (text) => String(text ?? "").split(",").map((s) => s.trim()).filter(Boolean);

// Changes the signed-in mentor's own list and sends back the new text
const changeSpecializations = (change) => asyncHandler(async (req, res) => {
  const name = String(req.body.name ?? "").trim();
  const specialization = await withTransaction(async (tx) => {
    const [mentor] = await tx(
      "SELECT m.Email, m.specialization FROM aiml_mentors m JOIN users u ON u.email = m.Email WHERE u.id = ? FOR UPDATE",
      [req.user.id]
    );
    if (!mentor) throw new HttpError(404, "Mentor not found");
    const text = change(splitList(mentor.specialization), name).join(", ") || null;
    await tx("UPDATE aiml_mentors SET specialization = ? WHERE Email = ?", [text, mentor.Email]);
    return text;
  });
  res.json({ specialization });
});

const isSame = (a, b) => a.toLowerCase() === b.toLowerCase();

// Add a specialization, or several separated by commas
router.post("/specializations", authenticateToken, authorizeRole(["mentor"]), changeSpecializations((list, name) => {
  const added = splitList(name);
  if (added.length === 0) throw new HttpError(400, "Enter a specialization");
  for (const item of added) {
    if (item.length > 60) throw new HttpError(400, "A specialization can have up to 60 characters");
    if (list.some((s) => isSame(s, item))) throw new HttpError(409, `${item} is already in your list`);
    list.push(item);
  }
  if (list.length > MAX_SPECIALIZATIONS) throw new HttpError(400, `You can add up to ${MAX_SPECIALIZATIONS} specializations`);
  return list;
}));

// Remove one specialization
router.delete("/specializations", authenticateToken, authorizeRole(["mentor"]), changeSpecializations((list, name) => {
  const left = list.filter((s) => !isSame(s, name));
  if (left.length === list.length) throw new HttpError(404, "This specialization is not in your list");
  return left;
}));

// Opens final reports for this mentor's students from a date on, for
// FINAL_REPORT_DAYS, or closes them (null). Stored in aiml_mentors.report_day.
router.put("/final-period", authenticateToken, authorizeRole(["mentor"]), asyncHandler(async (req, res) => {
  const date = req.body.date || null;
  if (date !== null) {
    const time = /^\d{4}-\d{2}-\d{2}$/.test(date) ? Date.parse(date) : NaN;
    // 2026-02-31 would be read as 3 March
    if (Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== date) throw new HttpError(400, "Choose a valid date");
    const [{ past }] = await query("SELECT ? < CURDATE() AS past", [date]);
    if (past) throw new HttpError(400, "Choose today or a later date");
  }
  const result = await query(
    "UPDATE aiml_mentors m JOIN users u ON u.email = m.Email SET m.report_day = ? WHERE u.id = ?",
    [date, req.user.id]
  );
  if (result.affectedRows === 0) throw new HttpError(404, "Mentor not found");
  res.json({ final_from: date });
}));

// Get mentor statistics (students count, slots remaining)
router.get("/stats", authenticateToken, authorizeRole(["mentor"]), asyncHandler(async (req, res) => {
  const mentorUserId = req.user.id;

  // Only this semester's students: older projects are 'completed'
  const [{ studentsCount, activeProjects }] = await query(
    `SELECT COUNT(DISTINCT p.student_id) + COUNT(g.student_id) AS studentsCount, COUNT(DISTINCT p.id) AS activeProjects
     FROM projects p LEFT JOIN project_members g ON g.project_id = p.id AND g.status = 'accepted'
     WHERE p.mentor_id = ? AND p.status = 'active'`,
    [mentorUserId]
  );
  const [{ addedSlots, bookedSlots }] = await query(
    `SELECT (SELECT COUNT(*) FROM availability WHERE mentor_id = ? AND slot_date >= CURDATE()) AS addedSlots,
       (SELECT COUNT(*) FROM meetings mt WHERE mt.mentor_id = ? AND ${THIS_WEEK}) AS bookedSlots`,
    [mentorUserId, mentorUserId]
  );
  // The limits count for each student semester separately
  const semesters = await query(
    `SELECT s.semester,
       (SELECT COUNT(*) FROM projects p WHERE p.mentor_id = ? AND p.status = 'active' AND ${semesterOf("p.student_id")} = s.semester) AS projects,
       (SELECT COUNT(*) FROM meetings mt WHERE mt.mentor_id = ? AND ${THIS_WEEK} AND ${semesterOf("mt.student_id")} = s.semester) AS meetings
     FROM (SELECT DISTINCT TRIM(semester) AS semester FROM aiml_students) s
     WHERE s.semester IN (?) ORDER BY FIELD(s.semester, ?)`,
    [mentorUserId, mentorUserId, PBL_SEMESTERS, PBL_SEMESTERS]
  );

  res.json({
    studentsCount,
    activeProjects,
    maxProjects: MAX_PROJECTS, // per semester
    addedSlots,
    bookedSlots, // meetings this week
    totalSlots: MAX_MEETINGS, // meetings per semester and week
    semesters,
  });
}));

// Get mentor by ID (for frontend compatibility)
router.get("/:mentorId", authenticateToken, asyncHandler(async (req, res) => {
  const [mentor] = await query(`SELECT ${PUBLIC_COLUMNS} FROM aiml_mentors WHERE sno = ?`, [req.params.mentorId]);
  if (!mentor) throw new HttpError(404, "Mentor not found");
  res.json(mentor);
}));

export default router;
