import React from "react";
import { mentorAnswer, needsHod } from "../utils/reports";

const formatDate = (date) =>
  new Date(date).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

const Line = ({ role, name, isSigned, note }) =>
  isSigned ? (
    <div style={{ color: "#14663d" }}>✓ {role}: <strong>{name}</strong>{note}</div>
  ) : (
    <div style={{ color: "#6b6259" }}>{role}: {name && `${name}, `}not signed yet</div>
  );

// Students and the mentor sign inside the file and the mentor confirms it, the
// HOD signs here
export default function Signatures({ report }) {
  const students = report.student_signatures || [];
  const names = (list) => list.map((s) => s.name).join(", ");
  const signed = students.filter((s) => s.signed_at);
  const missing = students.filter((s) => !s.signed_at);
  return (
    <div style={{ fontSize: "0.88rem" }}>
      {signed.length > 0 && <Line role={signed.length > 1 ? "Students" : "Student"} name={names(signed)} isSigned />}
      {missing.length > 0 && <Line role={missing.length > 1 ? "Students" : "Student"} name={names(missing)} />}
      {mentorAnswer(report) === "yes" && <Line role="Mentor" name={report.mentor_signed_by} isSigned />}
      {mentorAnswer(report) === "no" && (
        <div style={{ color: "#b3261e" }}>✗ Mentor: {report.mentor_signed_by} says the signature is missing</div>
      )}
      {!mentorAnswer(report) && <div style={{ color: "#6b6259" }}>Mentor: has not confirmed yet</div>}
      {needsHod(report) && (
        <Line
          role="HOD"
          name={report.hod_signed_by}
          isSigned={Boolean(report.hod_signed_at)}
          note={report.hod_signed_at && `, ${formatDate(report.hod_signed_at)}`}
        />
      )}
    </div>
  );
}
