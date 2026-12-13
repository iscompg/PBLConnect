import React, { useEffect, useState } from "react";
import api from "../utils/api";
import "./coordinatorDashboard.css";
import { useNavigate } from "react-router-dom";
import CoordinatorPeople from "./coordinatorPeople";
import CoordinatorProjects from "./coordinatorProjects";
import CoordinatorReports from "./coordinatorReports";
import CoordinatorSemester from "./coordinatorSemester";
import CoordinatorBatches from "./coordinatorBatches";
import { waitsForHod } from "../utils/reports";
import { ARCHIVED, isSemesterDue, PBL_SEMESTERS, semesterLabel } from "../utils/semesters";

const TABS = ["overview", "students", "mentors", "projects", "reports", "semester"];

export default function CoordinatorDashboard() {
  const navigate = useNavigate();
  const token = localStorage.getItem("token");

  const [activeTab, setActiveTab] = useState("overview");
  const [semesterFilter, setSemesterFilter] = useState("");
  const [students, setStudents] = useState([]);
  const [mentors, setMentors] = useState([]);
  const [projects, setProjects] = useState([]);
  const [reports, setReports] = useState([]);
  const [reportView, setReportView] = useState("");
  const [semesters, setSemesters] = useState({ counts: [], now: [], next: [], next_date: "" });
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState(null); // { type: "success" | "error", text }

  useEffect(() => {
    if (!token) {
      navigate("/login");
      return;
    }
    fetchAll();
  }, [token, navigate]);

  const fetchAll = async () => {
    try {
      const [s, m, p, r, sem] = await Promise.all([
        api.get("/coordinator/students"),
        api.get("/coordinator/mentors"),
        api.get("/coordinator/projects"),
        api.get("/reports"),
        api.get("/coordinator/semester")
      ]);
      setStudents(s.data);
      setMentors(m.data);
      setProjects(p.data);
      setReports(r.data);
      setSemesters(sem.data);
    } catch (err) {
      console.error("Error fetching data:", err);
      setNotice({ type: "error", text: err.response?.data?.error || "Failed to load coordinator data" });
    } finally {
      setLoading(false);
    }
  };

  // After a change: show the result and load the new data
  const handleChanged = (text) => {
    setNotice({ type: "success", text });
    fetchAll();
  };
  const handleError = (text) => setNotice({ type: "error", text });

  const openTab = (tab, { semester = "", view = "" } = {}) => {
    setSemesterFilter(semester);
    setReportView(view);
    setActiveTab(tab);
    setNotice(null);
  };

  const logout = () => {
    localStorage.clear();
    navigate("/login");
  };

  if (loading) return <div className="coordinator-dashboard"><p className="coord-empty">Loading...</p></div>;

  const currentStudents = students.filter((s) => s.semester !== ARCHIVED);
  const countIn = (semester) => students.filter((s) => s.semester === semester).length;
  const withMentor = currentStudents.filter((s) => s.mentor_name).length;
  const largest = Math.max(1, ...PBL_SEMESTERS.map(countIn));
  const withStatus = (status) => projects.filter((p) => p.status === status).length;

  return (
    <div className="coordinator-dashboard">
      <header className="coord-header">
        <div>
          <h1>Coordinator Dashboard</h1>
          <p>Project Based Learning, semesters III to VI</p>
        </div>
        <button onClick={logout} className="coord-btn">Logout</button>
      </header>

      <nav className="coord-tabs">
        {TABS.map((tab) => (
          <button key={tab} className={activeTab === tab ? "active" : ""} onClick={() => openTab(tab)}>
            {tab[0].toUpperCase() + tab.slice(1)}
          </button>
        ))}
      </nav>

      <main className="coord-content">
        {notice && (
          <div className={`coord-notice ${notice.type}`} role="status">
            <span>{notice.text}</span>
            <button onClick={() => setNotice(null)} aria-label="Close message">×</button>
          </div>
        )}

        {activeTab === "overview" && (
          <>
            {isSemesterDue(semesters) && (
              <div className="coord-notice due">
                <span>It is time to start the new semester.</span>
                <button className="coord-link" onClick={() => openTab("semester")}>Open Semester</button>
              </div>
            )}
            <div className="coord-stats">
              <button className="coord-stat" onClick={() => openTab("students")}>
                <span>Current students</span>
                <strong>{currentStudents.length}</strong>
                <small>{withMentor} with a mentor</small>
              </button>
              <button className="coord-stat" onClick={() => openTab("mentors")}>
                <span>Mentors</span>
                <strong>{mentors.length}</strong>
                <small>{mentors.filter((m) => m.registered).length} registered</small>
              </button>
              <button className="coord-stat" onClick={() => openTab("projects")}>
                <span>Current projects</span>
                <strong>{withStatus("active")}</strong>
                <small>{withStatus("pending")} waiting for a mentor</small>
              </button>
              <button className="coord-stat" onClick={() => openTab("reports", { view: "sign" })}>
                <span>Reports to sign</span>
                <strong>{reports.filter(waitsForHod).length}</strong>
                <small>{reports.length} reports in total</small>
              </button>
              <button className="coord-stat" onClick={() => openTab("students", { semester: ARCHIVED })}>
                <span>Archived students</span>
                <strong>{countIn(ARCHIVED)}</strong>
                <small>finished semester VI</small>
              </button>
            </div>

            <section className="coord-card">
              <h2>Students by semester</h2>
              {PBL_SEMESTERS.map((semester) => (
                <button key={semester} className="coord-bar" onClick={() => openTab("students", { semester })}>
                  <span>{semesterLabel(semester)}</span>
                  <span className="coord-bar-track">
                    <span style={{ width: `${(countIn(semester) / largest) * 100}%` }} />
                  </span>
                  <strong>{countIn(semester)}</strong>
                </button>
              ))}
            </section>
          </>
        )}

        {(activeTab === "students" || activeTab === "mentors") && (
          <CoordinatorPeople
            key={activeTab}
            kind={activeTab}
            people={activeTab === "students" ? students : mentors}
            semester={semesterFilter}
            onSemesterChange={setSemesterFilter}
            onChanged={handleChanged}
            onError={handleError}
          />
        )}

        {activeTab === "projects" && (
          <CoordinatorProjects projects={projects} mentors={mentors} onChanged={handleChanged} onError={handleError} />
        )}

        {activeTab === "reports" && (
          <CoordinatorReports reports={reports} startView={reportView} onChanged={handleChanged} onError={handleError} />
        )}

        {activeTab === "semester" && (
          <>
            <CoordinatorSemester
              semesters={semesters}
              projects={projects}
              reports={reports}
              onChanged={handleChanged}
              onError={handleError}
            />
            <CoordinatorBatches onChanged={handleChanged} onError={handleError} />
          </>
        )}
      </main>
    </div>
  );
}
