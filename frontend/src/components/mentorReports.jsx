import React, { useState } from "react";
import api from "../utils/api";
import openReport from "../utils/openReport";
import { mentorAnswer, reportLabel, waitsForMentor } from "../utils/reports";
import { PBL_SEMESTERS } from "../utils/semesters";
import { addDays, formatDate, toDateString } from "../utils/meetings";
import Signatures from "./signatures";

// Same as in backend/utils/limits.js
const WEEKLY_REPORTS = 8;
const FINAL_REPORT_DAYS = 14;

// Final reports can be uploaded for two weeks from the day the mentor chooses.
// `from` is that day, or null.
function FinalPeriod({ from, onChanged, onError }) {
  const today = toDateString(new Date());
  const until = from && addDays(from, FINAL_REPORT_DAYS);
  const isSet = Boolean(from) && until >= today; // open now, or planned
  const [date, setDate] = useState(isSet ? from : today);

  // An empty date closes them
  const save = async (newDate) => {
    if (!newDate && !window.confirm("Stop accepting final reports? You can open them again later.")) return;
    try {
      await api.put("/mentors/final-period", { date: newDate || null });
      setDate(newDate || today);
      onChanged(
        newDate
          ? `Your students can upload their final report from ${formatDate(newDate)} to ${formatDate(addDays(newDate, FINAL_REPORT_DAYS))}`
          : "Final reports are closed",
        newDate || null
      );
    } catch (err) {
      onError(err.response?.data?.error || "Could not save the date");
    }
  };

  return (
    <form
      className="info-card final-period"
      onSubmit={(e) => {
        e.preventDefault();
        save(date);
      }}
    >
      <p>
        <strong>Final reports:</strong>{" "}
        {isSet
          ? `${from > today ? "will open" : "open"} from ${formatDate(from)} to ${formatDate(until)}`
          : "closed. Your students can't upload their final report until you open it."}
      </p>
      <label>
        {isSet ? "New first day:" : "First day:"}{" "}
        <input type="date" min={today} value={date} onChange={(e) => setDate(e.target.value)} required />
      </label>{" "}
      <button type="submit" className="review-btn" disabled={!date || (isSet && date === from)}>
        {isSet ? "Change Date" : "Open Final Reports"}
      </button>{" "}
      {isSet && <button type="button" className="review-btn" onClick={() => save("")}>Close Final Reports</button>}
      <p className="feedback-text">
        {date && `Students get 2 weeks: from ${formatDate(date)} to ${formatDate(addDays(date, FINAL_REPORT_DAYS))}. `}
        A group needs all {WEEKLY_REPORTS} weekly progress reports before its final report.
      </p>
    </form>
  );
}

// One report: the file, the question about the mentor's signature, and feedback
function ReportRow({ report, onChanged, onError }) {
  const [feedback, setFeedback] = useState(null); // text while writing, otherwise null
  const [isChanging, setIsChanging] = useState(false);
  const answer = mentorAnswer(report);
  const isLocked = Boolean(report.hod_signed_at);

  const view = async () => {
    try {
      await openReport(report);
    } catch {
      onError("Could not open this report");
    }
  };

  const sendAnswer = async (isSigned) => {
    try {
      const res = await api.put(`/reports/${report.id}/check`, { signed: isSigned });
      setIsChanging(false);
      if (!isSigned) setFeedback(report.feedback || ""); // so the mentor can say what is wrong
      onChanged(res.data.message);
    } catch (err) {
      onError(err.response?.data?.error || "Could not save your answer");
    }
  };

  const saveFeedback = async (e) => {
    e.preventDefault();
    try {
      await api.put(`/reports/${report.id}`, { status: "reviewed", feedback: feedback.trim() });
      setFeedback(null);
      onChanged("Feedback saved");
    } catch (err) {
      onError(err.response?.data?.error || "Could not save the feedback");
    }
  };

  return (
    <li className="mentor-report">
      <div className="mentor-report-head">
        <div>
          <strong>{reportLabel(report)}</strong>
          {report.title !== reportLabel(report) && `: ${report.title}`}
          <div className="feedback-text">
            Uploaded by {report.student_name} on {new Date(report.submitted_at).toLocaleDateString("en-GB")}
          </div>
          {report.feedback && <div className="feedback-text">Your feedback: {report.feedback}</div>}
        </div>
        <Signatures report={report} />
        <div>
          <button type="button" className="review-btn" onClick={view}>View</button>{" "}
          {!isLocked && feedback === null && (
            <button type="button" className="review-btn" onClick={() => setFeedback(report.feedback || "")}>
              {report.feedback ? "Edit Feedback" : "Write Feedback"}
            </button>
          )}{" "}
          {!isLocked && answer && !isChanging && (
            <button type="button" className="review-btn" onClick={() => setIsChanging(true)}>Change Answer</button>
          )}
        </div>
      </div>

      {!isLocked && (!answer || isChanging) && (
        <div className="mentor-question">
          <span>Did you check this report with the group offline, and is your signature in this file?</span>
          <button type="button" className="review-btn" onClick={() => sendAnswer(true)}>Yes</button>
          <button type="button" className="review-btn" onClick={() => sendAnswer(false)}>No</button>
        </div>
      )}

      {feedback !== null && (
        <form onSubmit={saveFeedback} className="review-form">
          <textarea
            aria-label="Feedback"
            value={feedback}
            onChange={(e) => setFeedback(e.target.value)}
            placeholder="Write your feedback for the group"
            rows="3"
            required
          />
          <div>
            <button type="submit" className="review-btn" disabled={!feedback.trim()}>Save Feedback</button>{" "}
            <button type="button" className="review-btn" onClick={() => setFeedback(null)}>Close</button>
          </div>
        </form>
      )}
    </li>
  );
}

// All reports of one group in one semester
function ProjectReports({ project, onChanged, onError }) {
  const { title, students, reports } = project;
  const waiting = reports.filter(waitsForMentor).length;
  const [isOpen, setIsOpen] = useState(waiting > 0);
  const accepted = reports.filter((r) => mentorAnswer(r) !== "no");
  const weekly = accepted.filter((r) => r.type === "progress").length;

  return (
    <details className="info-card project-reports" open={isOpen} onToggle={(e) => setIsOpen(e.currentTarget.open)}>
      <summary>
        <strong>{title}</strong>
        <span>{students}</span>
        <span>
          {weekly} of {WEEKLY_REPORTS} weekly reports, final report {accepted.some((r) => r.type === "final") ? "uploaded" : "not uploaded"}
        </span>
        {waiting > 0 && <span className="to-check">{waiting} to check</span>}
      </summary>
      <ul>
        {reports.map((r) => <ReportRow key={r.id} report={r} onChanged={onChanged} onError={onError} />)}
      </ul>
    </details>
  );
}

const studentNames = (report) =>
  (report.student_signatures || []).map((s) => s.name).sort().join(", ") || report.student_name;

// Reports -> [{ key, label, projects: [{ key, title, students, reports }] }],
// this semester first, weekly reports in order and the final report last
const bySemester = (reports) => {
  const order = (r) => (r.type === "final" ? 100 : r.week || 0);
  const semesters = new Map();
  for (const r of [...reports].sort((a, b) => order(a) - order(b) || a.id - b.id)) {
    const isEarlier = Boolean(r.is_archived);
    const key = `${isEarlier ? 1 : 0}-${PBL_SEMESTERS.indexOf(r.semester)}`;
    if (!semesters.has(key)) {
      semesters.set(key, {
        key,
        label: `${r.semester ? `Semester ${r.semester}` : "No semester"}${isEarlier ? " (finished)" : ""}`,
        projects: new Map()
      });
    }
    const { projects } = semesters.get(key);
    const projectKey = r.project_id || studentNames(r);
    if (!projects.has(projectKey)) {
      projects.set(projectKey, { key: projectKey, title: r.project_title || "Other reports", students: studentNames(r), reports: [] });
    }
    projects.get(projectKey).reports.push(r);
  }
  return [...semesters.values()]
    .sort((a, b) => a.key.localeCompare(b.key))
    .map((s) => ({ ...s, projects: [...s.projects.values()].sort((a, b) => a.title.localeCompare(b.title)) }));
};

// The mentor's reports, sorted by semester and project
export default function MentorReports({ reports, finalFrom, onChanged, onPeriodChanged, onError }) {
  const [semester, setSemester] = useState("");
  const [onlyWaiting, setOnlyWaiting] = useState(false);
  const [search, setSearch] = useState("");

  const waiting = reports.filter(waitsForMentor).length;
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const all = bySemester(reports);
  const shown = all
    .filter((s) => !semester || s.key === semester)
    .map((s) => ({
      ...s,
      projects: s.projects.filter((p) => {
        const text = `${p.title} ${p.students}`.toLowerCase();
        return (!onlyWaiting || p.reports.some(waitsForMentor)) && words.every((word) => text.includes(word));
      })
    }))
    .filter((s) => s.projects.length > 0);

  return (
    <div className="overview-section">
      <h2>Reports</h2>
      <FinalPeriod from={finalFrom} onChanged={onPeriodChanged} onError={onError} />

      {reports.length === 0 ? (
        <p className="empty">No reports uploaded yet</p>
      ) : (
        <div className="report-filters">
          <input
            type="search"
            aria-label="Search projects"
            placeholder="Search project or student..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <select aria-label="Semester" value={semester} onChange={(e) => setSemester(e.target.value)}>
            <option value="">All semesters</option>
            {all.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
          </select>
          <label>
            <input type="checkbox" checked={onlyWaiting} onChange={(e) => setOnlyWaiting(e.target.checked)} />{" "}
            Only with reports to check ({waiting})
          </label>
        </div>
      )}
      {reports.length > 0 && shown.length === 0 && <p className="empty">No reports here</p>}

      {shown.map((s) => (
        <section key={s.key}>
          <h3 className="semester-title">{s.label}</h3>
          {s.projects.map((p) => (
            <ProjectReports key={p.key} project={p} onChanged={onChanged} onError={onError} />
          ))}
        </section>
      ))}
    </div>
  );
}
