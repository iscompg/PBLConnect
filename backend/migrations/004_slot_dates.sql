-- Free time is given for a date instead of repeating every week
ALTER TABLE availability ADD COLUMN slot_date DATE NULL AFTER mentor_id;

-- Existing slots get the date of their next weekday, booked ones that of their meeting
UPDATE availability
SET slot_date = CURDATE() + INTERVAL MOD(
  FIELD(day, 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday') + 6 - WEEKDAY(CURDATE()), 7) DAY;

UPDATE availability a
SET a.status = 'free'
WHERE a.status = 'booked' AND NOT EXISTS (
  SELECT 1 FROM meetings mt
  WHERE mt.mentor_id = a.mentor_id AND mt.meeting_time = a.start_time AND DAYNAME(mt.meeting_date) = a.day
    AND mt.status = 'scheduled' AND mt.meeting_date >= CURDATE());

UPDATE availability a
JOIN meetings mt ON mt.mentor_id = a.mentor_id AND mt.meeting_time = a.start_time AND DAYNAME(mt.meeting_date) = a.day
  AND mt.status = 'scheduled' AND mt.meeting_date >= CURDATE()
SET a.slot_date = mt.meeting_date
WHERE a.status = 'booked';

ALTER TABLE availability MODIFY slot_date DATE NOT NULL;
