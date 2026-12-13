import { groupIds } from "./groups.js";
import { DAYS_BETWEEN_REPORTS, PROGRESS_REPORTS } from "./limits.js";

// What a project's group has handed in this semester and what may come next
export const reportPlan = async (run, project, semester) => {
  const group = await groupIds(run, project);
  const reports = await run(
    `SELECT r.type, r.week FROM reports r
     WHERE r.semester = ? AND r.type IN ('progress', 'final') AND (r.student_id IN (?)
       OR EXISTS (SELECT 1 FROM report_signatures s WHERE s.report_id = r.id AND s.student_id IN (?)))`,
    [semester, group, group]
  );
  // Dates are compared in MySQL, which also writes submitted_at
  const [dates] = await run(
    `SELECT DATE_FORMAT(next_day, '%Y-%m-%d') AS next_day, COALESCE(next_day <= CURDATE(), 1) AS waited,
       DATE_FORMAT(report_day, '%Y-%m-%d') AS report_day, COALESCE(report_day = CURDATE(), 0) AS is_report_day
     FROM (SELECT
       (SELECT DATE(MAX(r.submitted_at)) + INTERVAL ? DAY FROM reports r
        WHERE r.semester = ? AND r.type = 'progress' AND (r.student_id IN (?)
          OR EXISTS (SELECT 1 FROM report_signatures s WHERE s.report_id = r.id AND s.student_id IN (?)))) AS next_day,
       (SELECT IF(m.report_day >= CURDATE(), m.report_day, NULL) FROM users u JOIN aiml_mentors m ON m.Email = u.email
        WHERE u.id = ?) AS report_day) AS d`,
    [DAYS_BETWEEN_REPORTS, semester, group, group, project.mentor_id]
  );

  const weeks = reports.filter((r) => r.type === "progress").map((r) => r.week);
  const allWeeks = Array.from({ length: PROGRESS_REPORTS }, (_, i) => i + 1);
  const nextWeek = allWeeks.find((week) => !weeks.includes(week)) ?? null;
  const finalDone = reports.some((r) => r.type === "final");
  return {
    group,
    total: PROGRESS_REPORTS,
    weeks_done: allWeeks.filter((week) => weeks.includes(week)),
    next_week: nextWeek,
    next_day: dates.next_day, // the first day the next progress report is allowed
    report_day: dates.report_day, // the mentor's day for handing in everything together
    can_progress: nextWeek !== null && Boolean(dates.waited || dates.is_report_day),
    final_done: finalDone,
    can_final: !finalDone && nextWeek === null, // only after all progress reports
  };
};
