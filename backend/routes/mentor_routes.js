import express from "express";
import { query } from "../db.js";
import { authenticateToken, authorizeRole } from "../middleware/auth.js";
import { asyncHandler, HttpError } from "../utils/helpers.js";
import { MAX_PROJECTS, MAX_SLOTS } from "../utils/limits.js";
import { releaseFinishedSlots } from "../utils/slots.js";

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

  // Only this semester's students: older projects are 'completed'
  const [{ studentsCount, activeProjects }] = await query(
    "SELECT COUNT(DISTINCT student_id) AS studentsCount, COUNT(*) AS activeProjects FROM projects WHERE mentor_id = ? AND status = 'active'",
    [mentorUserId]
  );
  await releaseFinishedSlots();
  const [{ addedSlots, bookedSlots }] = await query(
    "SELECT COUNT(*) AS addedSlots, COUNT(IF(status = 'booked', 1, NULL)) AS bookedSlots FROM availability WHERE mentor_id = ?",
    [mentorUserId]
  );

  res.json({
    studentsCount,
    activeProjects,
    maxProjects: MAX_PROJECTS,
    addedSlots,
    bookedSlots,
    remainingSlots: Math.max(0, MAX_SLOTS - addedSlots), // how many can still be added
    totalSlots: MAX_SLOTS,
  });
}));

// Get mentor by ID (for frontend compatibility)
router.get("/:mentorId", authenticateToken, asyncHandler(async (req, res) => {
  const [mentor] = await query(`SELECT ${PUBLIC_COLUMNS} FROM aiml_mentors WHERE sno = ?`, [req.params.mentorId]);
  if (!mentor) throw new HttpError(404, "Mentor not found");
  res.json(mentor);
}));

export default router;
