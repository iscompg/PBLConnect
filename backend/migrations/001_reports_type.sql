-- Allow the report types offered by the student upload form.
-- The original values stay valid and 'report' stays the default.
ALTER TABLE reports
  MODIFY COLUMN type ENUM('report', 'presentation', 'other', 'progress', 'weekly', 'monthly', 'final') DEFAULT 'report';
