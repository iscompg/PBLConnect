// coordinator_routes.js
import express from "express";
import db, { query, withTransaction } from "../db.js";
import { authenticateToken, authorizeRole } from "../middleware/auth.js";
import { asyncHandler, HttpError } from "../utils/helpers.js";
import { deleteBatch, listBatches } from "../utils/batches.js";
import { GROUP_MEMBERS } from "../utils/groups.js";
import { removeUpload } from "../utils/uploads.js";
import { semesterCalendar, semesterCounts, startNewSemester } from "../utils/semester.js";

const router = express.Router();

// ✅ GET ALL STUDENTS
router.get("/students", authenticateToken, authorizeRole(["coordinator"]), (req, res) => {
  const query = `
    SELECT s.*, u.is_activated AS registered,
      (SELECT COALESCE(m.facultyname, mu.user_name) FROM projects p
       JOIN users mu ON mu.id = p.mentor_id AND mu.role = 'mentor'
       LEFT JOIN aiml_mentors m ON m.Email = mu.email
       WHERE p.status = 'active' AND (p.student_id = u.id OR p.id IN (
         SELECT g.project_id FROM project_members g WHERE g.student_id = u.id AND g.status = 'accepted')) LIMIT 1) AS mentor_name
    FROM aiml_students s
    LEFT JOIN users u ON u.email = s.Email AND u.role = 'student'
    ORDER BY s.studentname`;
  
  db.query(query, (err, results) => {
    if (err) {
      console.error("Error fetching students:", err);
      return res.status(500).json({ error: "Database query failed" });
    }
    res.json(results);
  });
});

// ✅ GET ALL MENTORS
router.get("/mentors", authenticateToken, authorizeRole(["coordinator"]), (req, res) => {
  const query = `
    SELECT m.*, u.is_activated AS registered,
      (SELECT COUNT(*) FROM projects p WHERE p.mentor_id = u.id AND p.status = 'active') AS active_projects
    FROM aiml_mentors m
    LEFT JOIN users u ON u.email = m.Email AND u.role = 'mentor'
    ORDER BY m.facultyname`;
  
  db.query(query, (err, results) => {
    if (err) {
      console.error("Error fetching mentors:", err);
      return res.status(500).json({ error: "Database query failed" });
    }
    res.json(results);
  });
});

// ✅ GET ALL PROJECTS WITH STUDENT AND MENTOR DETAILS
router.get("/projects", authenticateToken, authorizeRole(["coordinator"]), (req, res) => {
  // This query joins 3 tables to get complete information
  const query = `
    SELECT 
      p.id,
      p.title,
      p.description,
      p.status,
      p.created_at,
      p.updated_at,
      s.studentname,
      s.Email as student_email,
      s.semester,
      m.sno as mentor_sno,
      m.facultyname,
      m.Email as mentor_email,
      ${GROUP_MEMBERS}
    FROM projects p
    LEFT JOIN users u_student ON p.student_id = u_student.id
    LEFT JOIN aiml_students s ON u_student.email = s.Email
    LEFT JOIN users u_mentor ON p.mentor_id = u_mentor.id
    LEFT JOIN aiml_mentors m ON u_mentor.email = m.Email
    ORDER BY p.created_at DESC
  `;
  
  db.query(query, (err, results) => {
    if (err) {
      console.error("Error fetching projects:", err);
      return res.status(500).json({ error: "Database query failed" });
    }
    res.json(results);
  });
});

// ✅ GET DASHBOARD STATISTICS
router.get("/stats", authenticateToken, authorizeRole(["coordinator"]), (req, res) => {
  // Count students
  db.query("SELECT COUNT(*) as count FROM aiml_students", (err, studentCount) => {
    if (err) {
      return res.status(500).json({ error: "Failed to fetch stats" });
    }

    // Count mentors
    db.query("SELECT COUNT(*) as count FROM aiml_mentors", (err, mentorCount) => {
      if (err) {
        return res.status(500).json({ error: "Failed to fetch stats" });
      }

      // Count projects
      db.query("SELECT COUNT(*) as count FROM projects", (err, projectCount) => {
        if (err) {
          return res.status(500).json({ error: "Failed to fetch stats" });
        }

        // Count pending projects
        db.query("SELECT COUNT(*) as count FROM projects WHERE status='pending'", (err, pendingCount) => {
          if (err) {
            return res.status(500).json({ error: "Failed to fetch stats" });
          }

          res.json({
            totalStudents: studentCount[0].count,
            totalMentors: mentorCount[0].count,
            totalProjects: projectCount[0].count,
            pendingProjects: pendingCount[0].count
          });
        });
      });
    });
  });
});

// How many students are in each semester, and who changes semester when
router.get("/semester", authenticateToken, authorizeRole(["coordinator"]), asyncHandler(async (req, res) => {
  res.json({ counts: await semesterCounts(query), ...semesterCalendar() });
}));

// Start a new semester. The body must contain the counts the coordinator saw,
// so a double click or an old browser tab cannot move everyone up twice.
router.post("/semester/advance", authenticateToken, authorizeRole(["coordinator"]), asyncHandler(async (req, res) => {
  const result = await withTransaction(async (tx) => {
    await tx("SELECT sno FROM aiml_students FOR UPDATE");
    const current = await semesterCounts(tx);
    if (JSON.stringify(current) !== JSON.stringify(req.body.current)) {
      throw new HttpError(409, "The semesters have changed in the meantime. Reload the page and check again.");
    }
    return startNewSemester(tx);
  });
  res.json({ message: "New semester started", ...result });
}));

// The name that appears when the coordinator (HOD) signs a report
router.get("/me", authenticateToken, authorizeRole(["coordinator"]), asyncHandler(async (req, res) => {
  const [me] = await query("SELECT user_name AS name FROM users WHERE id = ?", [req.user.id]);
  if (!me) throw new HttpError(404, "Account not found");
  res.json(me);
}));

router.put("/me", authenticateToken, authorizeRole(["coordinator"]), asyncHandler(async (req, res) => {
  const name = String(req.body.name ?? "").trim();
  if (!name || name.length > 100) throw new HttpError(400, "Enter a name of up to 100 characters");
  await query("UPDATE users SET user_name = ? WHERE id = ?", [name, req.user.id]);
  res.json({ message: `You now sign as ${name}` });
}));

// Students grouped by the year they pass, and from when each group may be deleted
router.get("/batches", authenticateToken, authorizeRole(["coordinator"]), asyncHandler(async (req, res) => {
  res.json(await listBatches(query));
}));

// Delete an old batch for good. The body must contain the numbers the coordinator confirmed.
router.delete("/batches/:year", authenticateToken, authorizeRole(["coordinator"]), asyncHandler(async (req, res) => {
  const { students, files } = await withTransaction((tx) => deleteBatch(tx, Number(req.params.year), req.body));
  for (const file of files) await removeUpload(file);
  res.json({ message: `Batch ${req.params.year} deleted: ${students} student(s) and ${files.length} report(s)` });
}));

export default router;