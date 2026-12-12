import React from "react";
import { needsHod } from "../utils/reports";

const formatDate = (date) =>
  new Date(date).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

// Who signed a report, and when
export default function Signatures({ report }) {
  const line = (key, role, name, date) =>
    date ? (
      <div key={key} style={{ color: "#14663d" }}>✓ {role}: <strong>{name}</strong>, {formatDate(date)}</div>
    ) : (
      <div key={key} style={{ color: "#6b6259" }}>{role}: {name && `${name}, `}not signed yet</div>
    );
  return (
    <div style={{ fontSize: "0.88rem" }}>
      {(report.student_signatures || []).map((s) => line(s.name + s.student_id, "Student", s.name, s.signed_at))}
      {line("mentor", "Mentor", report.mentor_signed_by, report.mentor_signed_at)}
      {needsHod(report) && line("hod", "HOD", report.hod_signed_by, report.hod_signed_at)}
    </div>
  );
}
