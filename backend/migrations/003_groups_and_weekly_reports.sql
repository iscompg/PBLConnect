-- Classmates invited to a project. The student who sent it is projects.student_id.
CREATE TABLE project_members (
  project_id INT NOT NULL,
  student_id INT NOT NULL,
  status ENUM('invited', 'accepted') NOT NULL DEFAULT 'invited',
  created_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (project_id, student_id),
  CONSTRAINT fk_members_project FOREIGN KEY (project_id) REFERENCES projects (id) ON DELETE CASCADE,
  CONSTRAINT fk_members_student FOREIGN KEY (student_id) REFERENCES users (id) ON DELETE CASCADE
);

-- One row per student who has to sign a report; signed_at is empty until they do.
-- The name is stored as text, so it stays when an account is removed.
CREATE TABLE report_signatures (
  id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  report_id INT NOT NULL,
  student_id INT NULL,
  student_name VARCHAR(255) NOT NULL,
  signed_at TIMESTAMP NULL,
  UNIQUE KEY unique_report_student (report_id, student_id),
  CONSTRAINT fk_signatures_report FOREIGN KEY (report_id) REFERENCES reports (id) ON DELETE CASCADE,
  CONSTRAINT fk_signatures_student FOREIGN KEY (student_id) REFERENCES users (id) ON DELETE SET NULL
);

-- 1 to 8 for a weekly progress report, empty for a final report
ALTER TABLE reports ADD COLUMN week TINYINT NULL;

-- The day a mentor lets students hand in several progress reports at once
ALTER TABLE aiml_mentors ADD COLUMN report_day DATE NULL;
