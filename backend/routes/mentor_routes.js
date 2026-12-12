import express from "express";
import { query } from "../db.js";
import { authenticateToken, authorizeRole } from "../middleware/auth.js";
import { asyncHandler, HttpError } from "../utils/helpers.js";

const router = express.Router();

const TOTAL_SLOTS = 15;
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

// Update mentor specialty
router.put("/specialty", authenticateToken, authorizeRole(["mentor"]), asyncHandler(async (req, res) => {
  const { specialization } = req.body;
  if (!specialization) throw new HttpError(400, "Specialization is required");

  const result = await query(
    "UPDATE aiml_mentors SET specialization = ? WHERE Email = ?",
    [specialization, req.user.email]
  );
  if (result.affectedRows === 0) throw new HttpError(404, "Mentor not found");
  res.json({ message: "Specialty updated successfully" });
}));

// Get mentor statistics (students count, slots remaining)
router.get("/stats", authenticateToken, authorizeRole(["mentor"]), asyncHandler(async (req, res) => {
  const mentorUserId = req.user.id;

  // A student counts once, whether the mentor accepted the project or the request
  const [{ studentsCount }] = await query(
    `SELECT COUNT(*) AS studentsCount FROM (
       SELECT student_id FROM projects WHERE mentor_id = ? AND status IN ('active', 'completed')
       UNION
       SELECT student_id FROM mentor_requests WHERE mentor_id = ? AND status = 'accepted'
     ) AS assigned`,
    [mentorUserId, mentorUserId]
  );
  const [{ bookedSlots }] = await query(
    "SELECT COUNT(*) AS bookedSlots FROM availability WHERE mentor_id = ? AND status = 'booked'",
    [mentorUserId]
  );

  res.json({
    studentsCount,
    bookedSlots,
    remainingSlots: Math.max(0, TOTAL_SLOTS - bookedSlots),
    totalSlots: TOTAL_SLOTS,
  });
}));

// Get mentor by ID (for frontend compatibility)
router.get("/:mentorId", authenticateToken, asyncHandler(async (req, res) => {
  const [mentor] = await query(`SELECT ${PUBLIC_COLUMNS} FROM aiml_mentors WHERE sno = ?`, [req.params.mentorId]);
  if (!mentor) throw new HttpError(404, "Mentor not found");
  res.json(mentor);
}));

export default router;
