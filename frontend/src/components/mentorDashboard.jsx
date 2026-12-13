import React, { useEffect, useState } from "react";
import api from "../utils/api";
import { useNavigate } from "react-router-dom";
import { waitsForMentor } from "../utils/reports";
import MentorReports from "./mentorReports";
import { bookingWeek, divideTime, formatDate, formatTime, upcomingMeetings, weekName } from "../utils/meetings";
import "./mentorDashboard.css";

export default function MentorDashboard() {
  const [mentor, setMentor] = useState(null);
  const [activeTab, setActiveTab] = useState("overview");
  const [token] = useState(localStorage.getItem("token"));
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  // Overview tab state
  const [reports, setReports] = useState([]);
  const [availabilityForm, setAvailabilityForm] = useState({
    slot_date: "",
    start_time: "",
    end_time: "",
    location: "",
    slot_minutes: "20"
  });

  // Projects tab state
  const [projects, setProjects] = useState([]);
  const [stats, setStats] = useState({
    studentsCount: 0, activeProjects: 0, maxProjects: 7, bookedSlots: 0, totalSlots: 7, semesters: []
  });

  // Availability tab state
  const [slots, setSlots] = useState([]);
  const [meetings, setMeetings] = useState([]);
  const upcoming = upcomingMeetings(meetings);
  const toCheck = reports.filter(waitsForMentor).length;
  const week = bookingWeek(); // the dates free time can be added for
  const newSlots = divideTime(availabilityForm.start_time, availabilityForm.end_time, Number(availabilityForm.slot_minutes));

  // Specializations tab: the one being typed
  const [specialty, setSpecialty] = useState("");

  useEffect(() => {
    if (!token) {
      navigate("/login");
      return;
    }
    loadData();
  }, [token, navigate]);

  const loadData = async () => {
    try {
      setLoading(true);
      const res = await api.get("/mentors/me", {
        headers: { Authorization: `Bearer ${token}` }
      });
      setMentor(res.data);

      await loadReports();

      // Load projects
      const mentorSno = res.data.sno;
      const projectsRes = await api.get(`/projects/mentor/${mentorSno}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      setProjects(projectsRes.data);

      // Load stats
      const statsRes = await api.get("/mentors/stats", {
        headers: { Authorization: `Bearer ${token}` }
      });
      setStats(statsRes.data);

      await loadSchedule(mentorSno);
    } catch (err) {
      console.error("Error loading mentor data:", err);
      setError(err.response?.data?.error || "Failed to load data");
      if (err.response?.status === 401 || err.response?.status === 403) {
        localStorage.clear();
        navigate("/login");
      }
    } finally {
      setLoading(false);
    }
  };

  const loadReports = async () => {
    const res = await api.get("/reports");
    setReports(res.data);
  };

  const loadSchedule = async (mentorSno) => {
    const [slotsRes, meetingsRes] = await Promise.all([
      api.get(`/availability/mentor/${mentorSno}`),
      api.get(`/meetings/mentor/${mentorSno}`)
    ]);
    setSlots(slotsRes.data);
    setMeetings(meetingsRes.data);
  };

  const showError = (message) => {
    setError(message);
    setTimeout(() => setError(""), 3000);
  };

  const handleDeleteSlot = async (slotId) => {
    try {
      await api.delete(`/availability/${slotId}`);
      setSuccess("Time slot removed");
      loadData();
      setTimeout(() => setSuccess(""), 3000);
    } catch (err) {
      showError(err.response?.data?.error || "Failed to remove slot");
    }
  };

  const handleCancelMeeting = async (meetingId) => {
    if (!window.confirm("Cancel this meeting? The time slot will be free again.")) return;
    try {
      await api.put(`/meetings/${meetingId}`, { status: "cancelled" });
      setSuccess("Meeting cancelled");
      loadData();
      setTimeout(() => setSuccess(""), 3000);
    } catch (err) {
      showError(err.response?.data?.error || "Failed to cancel meeting");
    }
  };

  const showSuccess = (message) => {
    setSuccess(message);
    setTimeout(() => setSuccess(""), 3000);
  };

  const handleAddSlot = async (e) => {
    e.preventDefault();
    try {
      const res = await api.post("/availability", availabilityForm, {
        headers: { Authorization: `Bearer ${token}` }
      });
      setSuccess(res.data.message);
      setAvailabilityForm({ ...availabilityForm, slot_date: "", start_time: "", end_time: "", location: "" });
      loadData();
      setTimeout(() => setSuccess(""), 3000);
    } catch (err) {
      setError(err.response?.data?.error || "Failed to add slot");
      setTimeout(() => setError(""), 3000);
    }
  };

  const handleProjectAction = async (projectId, action) => {
    try {
      await api.put(`/projects/${projectId}`, {
        status: action === "accept" ? "active" : "rejected"
      }, {
        headers: { Authorization: `Bearer ${token}` }
      });
      setSuccess(`Project ${action}ed successfully!`);
      loadData();
      setTimeout(() => setSuccess(""), 3000);
    } catch (err) {
      console.error("Project update full error:", err);
      console.error("Backend response:", err.response?.data);
      console.error("Status code:", err.response?.status);
    
      setError(
        err.response?.data?.message ||
        err.response?.data?.error ||
        `Failed to ${action} project`
      );
    
      setTimeout(() => setError(""), 3000);
    }
  };

  const specializations = (mentor?.specialization || "").split(",").map((s) => s.trim()).filter(Boolean);

  const changeSpecialization = async (method, name) => {
    try {
      const res = await api.request({ method, url: "/mentors/specializations", data: { name } });
      setMentor((current) => ({ ...current, specialization: res.data.specialization }));
      setSuccess(method === "post" ? `${name.trim()} added` : `${name} removed`);
      setTimeout(() => setSuccess(""), 3000);
      return true;
    } catch (err) {
      setError(err.response?.data?.error || "Could not change your specializations");
      setTimeout(() => setError(""), 3000);
      return false;
    }
  };

  const addSpecialization = async (e) => {
    e.preventDefault();
    if (await changeSpecialization("post", specialty)) setSpecialty("");
  };

  if (loading) return <div className="mentor-dashboard"><p>Loading...</p></div>;
  if (!mentor) return <div className="mentor-dashboard"><p>No mentor data found</p></div>;

  return (
    <div className="mentor-dashboard">
      <div className="dashboard-header">
        <h1>Welcome, {mentor.facultyname}</h1>
        <button
          onClick={() => {
            localStorage.clear();
            navigate("/login");
          }}
          className="logout-btn"
        >
          Logout
        </button>
      </div>

      {error && <div className="error-banner">{error}</div>}
      {success && <div className="success-banner">{success}</div>}

      <div className="mentor-tabs">
        <button
          className={activeTab === "overview" ? "active" : ""}
          onClick={() => setActiveTab("overview")}
        >
          Overview
        </button>
        <button
          className={activeTab === "availability" ? "active" : ""}
          onClick={() => setActiveTab("availability")}
        >
          Availability
        </button>
        <button
          className={activeTab === "reports" ? "active" : ""}
          onClick={() => setActiveTab("reports")}
        >
          Reports{toCheck > 0 && ` (${toCheck})`}
        </button>
        <button
          className={activeTab === "projects" ? "active" : ""}
          onClick={() => setActiveTab("projects")}
        >
          Projects
        </button>
        <button
          className={activeTab === "specialty" ? "active" : ""}
          onClick={() => setActiveTab("specialty")}
        >
          Specializations
        </button>
      </div>

      <div className="tab-content">
        {activeTab === "overview" && (
          <div className="overview-section">
            <h2>Overview</h2>

            <div className="stats-card">
              <h3>Statistics</h3>
              <div className="stats-grid">
                <div className="stat-item">
                  <span className="stat-label">Students Assigned:</span>
                  <span className="stat-value">{stats.studentsCount}</span>
                </div>
                <div className="stat-item">
                  <span className="stat-label">Projects:</span>
                  <span className="stat-value">{stats.activeProjects}</span>
                </div>
                <div className="stat-item">
                  <span className="stat-label">Time Slots Added:</span>
                  <span className="stat-value">{slots.length}</span>
                </div>
                <div className="stat-item">
                  <span className="stat-label">Meetings {weekName()}:</span>
                  <span className="stat-value">{stats.bookedSlots}</span>
                </div>
              </div>
              {stats.semesters.length > 0 && (
                <table className="reports-table">
                  <thead>
                    <tr>
                      <th>Semester</th>
                      <th>Projects</th>
                      <th>Meetings {weekName()}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stats.semesters.map((s) => (
                      <tr key={s.semester}>
                        <td>{s.semester}</td>
                        <td>{s.projects} / {stats.maxProjects}</td>
                        <td>{s.meetings} / {stats.totalSlots}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            <div className="info-card">
              <h3>Upcoming Meetings</h3>
              {upcoming.length === 0 ? (
                <p className="empty">No meetings booked yet</p>
              ) : (
                <table className="reports-table">
                  <thead>
                    <tr>
                      <th>Student</th>
                      <th>Date</th>
                      <th>Time</th>
                      <th>Location</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {upcoming.map((m) => (
                      <tr key={m.id}>
                        <td>{m.group_names || m.student_name}<br /><small>{m.student_email}</small></td>
                        <td>{formatDate(m.meeting_date)}</td>
                        <td>{formatTime(m.meeting_time)}</td>
                        <td>{m.location || "-"}</td>
                        <td>
                          <button onClick={() => handleCancelMeeting(m.id)} className="review-btn">Cancel</button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            <div className="info-card">
              <h3>Reports</h3>
              <p>
                {toCheck === 0 ? "No reports are waiting for you." : `${toCheck} report${toCheck > 1 ? "s" : ""} waiting for you to check.`}
              </p>
              <button type="button" className="review-btn" onClick={() => setActiveTab("reports")}>Open Reports</button>
            </div>
          </div>
        )}

        {activeTab === "reports" && (
          <MentorReports
            reports={reports}
            finalFrom={mentor.report_day}
            onChanged={(message) => {
              showSuccess(message);
              loadReports();
            }}
            onPeriodChanged={(message, date) => {
              showSuccess(message);
              setMentor((current) => ({ ...current, report_day: date }));
            }}
            onError={showError}
          />
        )}

        {activeTab === "availability" && (
          <div className="overview-section">
            <h2>My Availability</h2>

            <div className="info-card">
              <h3>Add Free Time</h3>
              <p>
                Choose a date {weekName()} ({formatDate(week.first)} to {formatDate(week.last)}) and when you are
                free, between 9:00 AM and 6:00 PM. It is divided into short meetings automatically.
                Free time does not repeat, so add it again every week.
              </p>
              <form onSubmit={handleAddSlot} className="add-slot">
                <input
                  type="date"
                  aria-label="Date"
                  min={week.first}
                  max={week.last}
                  value={availabilityForm.slot_date}
                  onChange={(e) => setAvailabilityForm({ ...availabilityForm, slot_date: e.target.value })}
                  required
                />
                <input
                  type="time"
                  min="09:00"
                  max="18:00"
                  value={availabilityForm.start_time}
                  onChange={(e) => setAvailabilityForm({ ...availabilityForm, start_time: e.target.value })}
                  required
                />
                <input
                  type="time"
                  min="09:00"
                  max="18:00"
                  value={availabilityForm.end_time}
                  onChange={(e) => setAvailabilityForm({ ...availabilityForm, end_time: e.target.value })}
                  required
                />
                <input
                  type="text"
                  placeholder="Location (optional)"
                  value={availabilityForm.location}
                  onChange={(e) => setAvailabilityForm({ ...availabilityForm, location: e.target.value })}
                />
                <select
                  value={availabilityForm.slot_minutes}
                  onChange={(e) => setAvailabilityForm({ ...availabilityForm, slot_minutes: e.target.value })}
                >
                  <option value="20">20 min each</option>
                  <option value="15">15 min each</option>
                </select>
                <button type="submit">Add Slots</button>
              </form>
              {newSlots.length > 0 && (
                <p>
                  <strong>This adds {newSlots.length} slot{newSlots.length > 1 ? "s" : ""}:</strong> {newSlots.join(", ")}
                </p>
              )}
            </div>

            <div className="info-card">
              <h3>My Time Slots ({slots.length})</h3>
              <p>
                Add as many free slots as you like. Each semester can book at most {stats.totalSlots} of them per week.
              </p>
              {slots.length === 0 ? (
                <p className="empty">You have not added any time slots {weekName()} yet</p>
              ) : (
                <table className="reports-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Time</th>
                      <th>Location</th>
                      <th>Status</th>
                      <th>Booked By</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {slots.map((slot) => (
                      <tr key={slot.id}>
                        <td>{formatDate(slot.slot_date)}</td>
                        <td>{formatTime(slot.start_time)} - {formatTime(slot.end_time)}</td>
                        <td>{slot.location || "-"}</td>
                        <td><span className={`slot-${slot.status}`}>{slot.status}</span></td>
                        <td>
                          {slot.meeting_id ? slot.group_names || slot.student_name : "-"}
                        </td>
                        <td>
                          {slot.status === "free" && (
                            <button onClick={() => handleDeleteSlot(slot.id)} className="review-btn">Remove</button>
                          )}
                          {slot.meeting_id && (
                            <button onClick={() => handleCancelMeeting(slot.meeting_id)} className="review-btn">Cancel</button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}

        {activeTab === "projects" && (
          <div className="projects-section">
            <h2>Project Requests</h2>

            <div className="stats-card">
              <h3>Current Statistics</h3>
              <p><strong>Students Assigned:</strong> {stats.studentsCount}</p>
              <p>
                <strong>Projects:</strong>{" "}
                {stats.semesters.map((s) => `Semester ${s.semester}: ${s.projects} / ${stats.maxProjects}`).join(", ") || stats.activeProjects}
              </p>
            </div>

            {projects.length === 0 ? (
              <p className="empty">No project requests yet</p>
            ) : (
              <div className="projects-list">
                {projects.map((project) => (
                  <div key={project.id} className="project-card">
                    <h3>{project.title}</h3>
                    <p>
                      <strong>Student:</strong> {project.student_name}
                      {project.student_registrationno && ` (${project.student_registrationno})`}
                    </p>
                    <p><strong>Email:</strong> {project.student_email}</p>
                    {(project.members || []).length > 0 && (
                      <p>
                        <strong>Group:</strong>{" "}
                        {project.members.map((m) => `${m.name}${m.status === "invited" ? " (invited)" : ""}`).join(", ")}
                      </p>
                    )}
                    {project.student_semester && (
                      <p><strong>Semester / Section:</strong> {project.student_semester} / {project.student_section || "-"}</p>
                    )}
                    <p><strong>Status:</strong> <span className={`status-${project.status}`}>{project.status}</span></p>
                    {project.description && <p className="long-text"><strong>Description:</strong> {project.description}</p>}
                    {project.objectives && <p><strong>Objectives:</strong> {project.objectives}</p>}
                    {project.timeline && <p><strong>Timeline:</strong> {project.timeline}</p>}
                    {project.resources && <p><strong>Resources:</strong> {project.resources}</p>}
                    <p><strong>Created:</strong> {new Date(project.created_at).toLocaleDateString()}</p>
                    {project.status === "pending" && (
                      <div className="project-actions">
                        <button
                          onClick={() => handleProjectAction(project.id, "accept")}
                          className="accept-btn"
                        >
                          Accept
                        </button>
                        <button
                          onClick={() => handleProjectAction(project.id, "reject")}
                          className="reject-btn"
                        >
                          Reject
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {activeTab === "specialty" && (
          <div className="specialty-section">
            <h2>My Specializations</h2>
            <div className="info-card">
              {specializations.length === 0 ? (
                <p className="empty">You have not added any yet</p>
              ) : (
                <ul className="specialization-list">
                  {specializations.map((name) => (
                    <li key={name}>
                      {name}
                      <button onClick={() => changeSpecialization("delete", name)} aria-label={`Remove ${name}`} title="Remove">
                        ×
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <form onSubmit={addSpecialization} className="specialty-form">
                <label>
                  Add a specialization:
                  <input
                    type="text"
                    value={specialty}
                    onChange={(e) => setSpecialty(e.target.value)}
                    placeholder="For example: Machine Learning"
                    maxLength="60"
                    required
                  />
                </label>
                <button type="submit" className="update-btn" disabled={!specialty.trim()}>Add</button>
              </form>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
