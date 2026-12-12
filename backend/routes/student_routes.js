import express from "express";
import db from "../db.js";
import { authenticateToken, authorizeRole } from "../middleware/auth.js";
import { MAX_PROJECTS } from "../utils/limits.js";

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

// ✅ Get all mentors list
router.get("/mentors", authenticateToken, authorizeRole(["student"]), (req, res) => {
  const query = `
    SELECT m.sno, m.facultyname, m.specialization, m.Email,
      (SELECT COUNT(*) FROM availability a WHERE a.mentor_id = u.id AND a.status = 'free') AS free_slots,
      (SELECT COUNT(*) FROM projects p WHERE p.mentor_id = u.id AND p.status = 'active') AS active_projects,
      ? AS max_projects
    FROM aiml_mentors m
    LEFT JOIN users u ON u.email = m.Email AND u.role = 'mentor'
    ORDER BY m.sno`;
  db.query(query, [MAX_PROJECTS], (err, results) => {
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
