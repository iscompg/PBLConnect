import React, { useEffect, useState } from "react";
import api from "../utils/api";
import "./coordinatorDashboard.css";
import { useNavigate } from "react-router-dom";

export default function CoordinatorDashboard() {
  const navigate = useNavigate();
  const token = localStorage.getItem("token");

  const [activeTab, setActiveTab] = useState("overview");
  const [students, setStudents] = useState([]);
  const [mentors, setMentors] = useState([]);
  const [projects, setProjects] = useState([]);
  const [semesters, setSemesters] = useState([]);
  const [success, setSuccess] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!token) {
      navigate("/login");
      return;
    }
    fetchAll();
  }, [token, navigate]);

  const fetchAll = async () => {
    try {
      setLoading(true);
      const [s, m, p, sem] = await Promise.all([
        api.get("/coordinator/students"),
        api.get("/coordinator/mentors"),
        api.get("/coordinator/projects"),
        api.get("/coordinator/semester")
      ]);
      setStudents(s.data);
      setMentors(m.data);
      setProjects(p.data);
      setSemesters(sem.data);
    } catch (err) {
      console.error("Error fetching data:", err);
      setError(err.response?.data?.error || "Failed to load coordinator data");
    } finally {
      setLoading(false);
    }
  };

  const openProjects = projects.filter((p) => p.status === "active" || p.status === "pending").length;

  const startNewSemester = async () => {
    const answer = window.prompt(
      `This moves every student up one semester and closes ${openProjects} current project(s). ` +
      "It cannot be undone.\n\nType NEW SEMESTER to continue:"
    );
    if (answer?.trim().toUpperCase() !== "NEW SEMESTER") return;
    setError("");
    setSuccess("");
    try {
      const res = await api.post("/coordinator/semester/advance", { current: semesters });
      setSuccess(`New semester started. ${res.data.promoted} students moved up, ${res.data.completed} projects completed.`);
      fetchAll();
    } catch (err) {
      setError(err.response?.data?.error || "Could not start the new semester");
    }
  };

  const logout = () => {
    localStorage.clear();
    navigate("/login");
  };

  if (loading) return <div className="loading">Loading...</div>;

  return (
    <div className="coordinator-dashboard">

      {/* Header */}
      <div className="dashboard-header">
        <h1>Coordinator Dashboard</h1>
        <button onClick={logout} className="logout-btn">Logout</button>
      </div>

      {/* Tabs */}
      <div className="tabs">
        <button className={activeTab === "overview" ? "active" : ""} onClick={() => setActiveTab("overview")}>
          Overview
        </button>
        <button className={activeTab === "students" ? "active" : ""} onClick={() => setActiveTab("students")}>
          Students
        </button>
        <button className={activeTab === "mentors" ? "active" : ""} onClick={() => setActiveTab("mentors")}>
          Mentors
        </button>
        <button className={activeTab === "projects" ? "active" : ""} onClick={() => setActiveTab("projects")}>
          Projects
        </button>
        <button className={activeTab === "semester" ? "active" : ""} onClick={() => setActiveTab("semester")}>
          Semester
        </button>
      </div>

      <div className="main-content">
      {error && <p className="error-banner">{error}</p>}
      {success && <p className="success-banner">{success}</p>}

      {/* Overview */}
      {activeTab === "overview" && (
        <div className="stats">
          <div className="stat-card">
            <h3>Total Students</h3>
            <p>{students.length}</p>
          </div>

          <div className="stat-card">
            <h3>Total Mentors</h3>
            <p>{mentors.length}</p>
          </div>

          <div className="stat-card">
            <h3>Total Projects</h3>
            <p>{projects.length}</p>
          </div>
        </div>
      )}

      {/* Students */}
      {activeTab === "students" && (
        <div className="user-cards">
          {students.map((st) => (
            <div className="user-card" key={st.sno}>
              <h3>{st.studentname}</h3>
              <p><strong>Email:</strong> {st.Email}</p>
              <p><strong>Semester:</strong> {st.semester}</p>
              <p><strong>Section:</strong> {st.section}</p>
            </div>
          ))}
        </div>
      )}

      {/* Mentors */}
      {activeTab === "mentors" && (
        <div className="user-cards">
          {mentors.map((m) => (
            <div className="user-card" key={m.sno}>
              <h3>{m.facultyname}</h3>
              <p><strong>Email:</strong> {m.Email}</p>
              <p><strong>Specialization:</strong> {m.specialization}</p>
            </div>
          ))}
        </div>
      )}

      {/* Projects */}
      {activeTab === "projects" && (
        <div className="user-cards">
          {projects.map((p) => (
            <div className="user-card" key={p.id}>
              <h3>{p.title}</h3>
              <p><strong>Student:</strong> {p.studentname}</p>
              <p><strong>Mentor:</strong> {p.facultyname}</p>
              <p><strong>Status:</strong> {p.status}</p>
            </div>
          ))}
        </div>
      )}

      {/* Semester */}
      {activeTab === "semester" && (
        <div className="user-card">
          <h3>Current Semesters</h3>
          {semesters.map((s) => (
            <p key={s.semester}><strong>Semester {s.semester || "not set"}:</strong> {s.students} students</p>
          ))}
          <h3>Start a New Semester</h3>
          <p>Use this once, when the new semester begins. It will:</p>
          <ul>
            <li>move every student up one semester (students in semester VIII stay there)</li>
            <li>mark accepted projects as completed, so mentors have room again</li>
            <li>close requests that are still waiting</li>
            <li>let every student submit a new project</li>
          </ul>
          <button onClick={startNewSemester} className="logout-btn">Start New Semester</button>
        </div>
      )}
      </div>

    </div>
  );
}
