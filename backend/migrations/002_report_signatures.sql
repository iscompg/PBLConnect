-- The semester a report was made in, and who signed it.
-- Names are stored as text, so a signature stays when an account is removed.
ALTER TABLE reports
  ADD COLUMN semester VARCHAR(20) NULL,
  ADD COLUMN mentor_signed_by VARCHAR(255) NULL,
  ADD COLUMN mentor_signed_at TIMESTAMP NULL,
  ADD COLUMN hod_signed_by VARCHAR(255) NULL,
  ADD COLUMN hod_signed_at TIMESTAMP NULL;
