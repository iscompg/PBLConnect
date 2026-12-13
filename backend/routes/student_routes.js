import express from "express";
import db from "../db.js";
import { authenticateToken, authorizeRole } from "../middleware/auth.js";
import { MAX_MEETINGS, MAX_PROJECTS } from "../utils/limits.js";
import { semesterOf } from "../utils/semester.js";
import { NOT_STARTED, THIS_WEEK } from "../utils/slots.js";

const router = express.Router();

// ✅ Get logged-in student info
router.get("/me", authenticateToken, authorizeRole(["student"]), (req, res) => {
  const query = "SELECT * FROM aiml_students WHERE Email = ?";
  db.query(query, [req.user.email], (err, results) => {
    if (err) {
      console.error("DB Error:", err);
      return res.status(500).json({ error: "Database query failed" });
    }
    if (results.length === 0)
      return res.status(404).json({ error: "Student not found" });
    res.json(results[0]);
  });
});

// ✅ Get all mentors list, with the projects from the student's own semester and
// how many slots that semester can still book this week
router.get("/mentors", authenticateToken, authorizeRole(["student"]), (req, res) => {
  const query = `
    SELECT m.sno, m.facultyname, m.specialization, m.Email,
      GREATEST(0, LEAST(
        (SELECT COUNT(*) FROM availability a WHERE a.mentor_id = u.id AND a.status = 'free' AND ${NOT_STARTED}),
        ? - (SELECT COUNT(*) FROM meetings mt WHERE mt.mentor_id = u.id AND ${THIS_WEEK}
               AND ${semesterOf("mt.student_id")} <=> me.semester))) AS free_slots,
      (SELECT COUNT(*) FROM projects p WHERE p.mentor_id = u.id AND p.status = 'active'
         AND ${semesterOf("p.student_id")} <=> me.semester) AS active_projects,
      ? AS max_projects
    FROM aiml_mentors m
    JOIN (SELECT ${semesterOf("?")} AS semester) me
    LEFT JOIN users u ON u.email = m.Email AND u.role = 'mentor'
    ORDER BY m.sno`;
  db.query(query, [MAX_MEETINGS, MAX_PROJECTS, req.user.id], (err, results) => {
    if (err) {
      console.error("DB Error:", err);
      return res.status(500).json({ error: "Database query failed" });
    }
    res.json(results);
  });
});

// List all students (coordinator only)
router.get("/", authenticateToken, authorizeRole(["coordinator"]), (req, res) => {
  db.query("SELECT * FROM aiml_students ORDER BY studentname", (err, results) => {
    if (err) {
      console.error("DB Error:", err);
      return res.status(500).json({ error: "Database query failed" });
    }
    res.json(results);
  });
});

export default router;
