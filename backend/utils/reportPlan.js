import { groupIds } from "./groups.js";
import { FINAL_REPORT_DAYS, PROGRESS_REPORTS } from "./limits.js";

// What a project's group has handed in this semester and what may come next
export const reportPlan = async (run, project, semester) => {
  const group = await groupIds(run, project);
  const uploaded = await run(
    `SELECT r.id, r.type, r.week, r.file_path, r.mentor_signed_by IS NOT NULL AND r.mentor_signed_at IS NULL AS is_refused FROM reports r
     WHERE r.semester = ? AND r.type IN ('progress', 'final') AND (r.student_id IN (?)
       OR EXISTS (SELECT 1 FROM report_signatures s WHERE s.report_id = r.id AND s.student_id IN (?)))`,
    [semester, group, group]
  );
  // The mentor said that their signature is missing: to be uploaded again
  const refused = uploaded.filter((r) => r.is_refused);
  const reports = uploaded.filter((r) => !r.is_refused);

  // The mentor chooses the first day for final reports. They end FINAL_REPORT_DAYS later.
  const [period] = await run(
    `SELECT m.report_day AS final_from, DATE_FORMAT(m.report_day + INTERVAL ? DAY, '%Y-%m-%d') AS final_until,
       m.report_day <= CURDATE() AS has_started
     FROM users u JOIN aiml_mentors m ON m.Email = u.email
     WHERE u.id = ? AND m.report_day + INTERVAL ? DAY >= CURDATE()`,
    [FINAL_REPORT_DAYS, project.mentor_id, FINAL_REPORT_DAYS]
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
    refused: refused.map(({ id, type, week, file_path }) => ({ id, type, week, file_path })),
    can_progress: nextWeek !== null,
    final_from: period?.final_from ?? null, // empty while the mentor has not opened final reports
    final_until: period?.final_until ?? null,
    final_done: finalDone,
    // Only after all progress reports, and while the mentor accepts final reports
    can_final: !finalDone && nextWeek === null && Boolean(period?.has_started),
  };
};
