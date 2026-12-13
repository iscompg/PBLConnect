import React, { useEffect, useState } from "react";
import api from "../utils/api";
import openReport from "../utils/openReport";
import signReport from "../utils/signReport";
import Signatures from "./signatures";
import usePages from "./coordinatorPages";
import { PBL_SEMESTERS, semesterLabel } from "../utils/semesters";
import { reportLabel, waitsForHod, waitsForMentor } from "../utils/reports";

const VIEWS = {
  all: { label: "All", test: () => true },
  sign: { label: "Waiting for my signature", test: waitsForHod },
  mentor: { label: "Waiting for mentor", test: waitsForMentor },
  current: { label: "This semester", test: (r) => !r.is_archived },
  archive: { label: "Archive", test: (r) => Boolean(r.is_archived) }
};

export default function CoordinatorReports({ reports, startView, onChanged, onError }) {
  const [view, setView] = useState(startView || "all");
  const [semester, setSemester] = useState("");
  const [search, setSearch] = useState("");
  const [myName, setMyName] = useState("");
  const [newName, setNewName] = useState(null); // text while editing, otherwise null

  useEffect(() => {
    api.get("/coordinator/me")
      .then((res) => setMyName(res.data.name))
      .catch((err) => console.error("Could not load the signing name:", err));
  }, []);

  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const filtered = reports.filter((r) => {
    const text = [...(r.student_signatures || []).map((s) => s.name), r.student_name, r.student_email, r.student_registrationno, r.title, r.mentor_name, r.mentor_signed_by]
      .join(" ").toLowerCase();
    return VIEWS[view].test(r) && (!semester || r.semester === semester) && words.every((word) => text.includes(word));
  });
  const { shown, pager, firstPage } = usePages(filtered, `${filtered.length} ${filtered.length === 1 ? "report" : "reports"}`);

  const open = async (report) => {
    try {
      await openReport(report);
    } catch {
      onError("Could not open this report");
    }
  };

  const sign = async (report) => {
    try {
      const message = await signReport(report);
      if (message) onChanged(message);
    } catch (err) {
      onError(err.response?.data?.error || "Could not sign this report");
    }
  };

  const saveName = async (e) => {
    e.preventDefault();
    try {
      const res = await api.put("/coordinator/me", { name: newName });
      setMyName(newName.trim());
      setNewName(null);
      onChanged(res.data.message);
    } catch (err) {
      onError(err.response?.data?.error || "Could not change the name");
    }
  };

  return (
    <section className="coord-card">
      {newName === null ? (
        <p className="coord-sign-name">
          You sign as <strong>{myName}</strong> (HOD). When there is a new HOD, change the name here. Reports that are already signed keep the old name.{" "}
          <button className="coord-link" onClick={() => setNewName(myName)}>Change name</button>
        </p>
      ) : (
        <form className="coord-toolbar" onSubmit={saveName}>
          <input aria-label="Name for signing" value={newName} onChange={(e) => setNewName(e.target.value)} maxLength="100" required autoFocus />
          <button type="submit" className="coord-btn">Save name</button>
          <button type="button" className="coord-btn secondary" onClick={() => setNewName(null)}>Cancel</button>
        </form>
      )}

      <div className="coord-toolbar">
        <input
          type="search"
          aria-label="Search reports"
          placeholder="Search student, registration number, title or mentor..."
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            firstPage();
          }}
        />
        <select
          aria-label="Semester of the report"
          value={semester}
          onChange={(e) => {
            setSemester(e.target.value);
            firstPage();
          }}
        >
          <option value="">All semesters</option>
          {PBL_SEMESTERS.map((s) => <option key={s} value={s}>{semesterLabel(s)}</option>)}
        </select>
      </div>
      <div className="coord-filters">
        {Object.entries(VIEWS).map(([key, { label, test }]) => (
          <button
            key={key}
            className={view === key ? "active" : ""}
            onClick={() => {
              setView(key);
              firstPage();
            }}
          >
            {label} ({reports.filter(test).length})
          </button>
        ))}
      </div>

      {shown.length === 0 ? (
        <p className="coord-empty">No reports here</p>
      ) : (
        <div className="coord-table-wrap">
          <table className="coord-table">
            <thead>
              <tr>
                <th>Student</th>
                <th>Report</th>
                <th>Semester</th>
                <th>Mentor</th>
                <th>Signatures</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.id}>
                  <td><strong>{r.student_name}</strong><small>{r.student_registrationno || r.student_email}</small></td>
                  <td>{r.title}<small>{reportLabel(r)}, {new Date(r.submitted_at).toLocaleDateString("en-GB")}</small></td>
                  <td>{r.semester || "-"}{Boolean(r.is_archived) && <small>archived</small>}</td>
                  <td>{r.mentor_name || "-"}</td>
                  <td><Signatures report={r} /></td>
                  <td className="coord-row-actions">
                    <button onClick={() => open(r)}>View</button>
                    {waitsForHod(r) && <button onClick={() => sign(r)}>Sign</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {pager}
    </section>
  );
}
