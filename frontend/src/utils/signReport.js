import api from "./api";

// Asks first, then signs. Resolves to the message to show, or null if cancelled.
export default async function signReport(report) {
  const question =
    `Sign "${report.title}" by ${report.student_name}? Your name and today's date are added, and this cannot be undone.`;
  if (!window.confirm(question)) return null;
  const res = await api.post(`/reports/${report.id}/sign`);
  return res.data.message;
}
