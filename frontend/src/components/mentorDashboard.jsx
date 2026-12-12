import React, { useEffect, useState } from "react";
import api from "../utils/api";
import { useNavigate } from "react-router-dom";
import openReport from "../utils/openReport";
import signReport from "../utils/signReport";
import { reportLabel, waitsForMentor } from "../utils/reports";
import Signatures from "./signatures";
import { divideTime, formatDate, formatTime, upcomingMeetings } from "../utils/meetings";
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
  const [reportDay, setReportDay] = useState("");
  const [review, setReview] = useState(null); // { id, feedback } of the report being reviewed
  const [availabilityForm, setAvailabilityForm] = useState({
    day: "",
    start_time: "",
    end_time: "",
    location: "",
    slot_minutes: "20"
  });

  // Projects tab state
  const [projects, setProjects] = useState([]);
  const [stats, setStats] = useState({
    studentsCount: 0, activeProjects: 0, maxProjects: 7, bookedSlots: 0, remainingSlots: 7, totalSlots: 7
  });

  // Availability tab state
  const [slots, setSlots] = useState([]);
  const [meetings, setMeetings] = useState([]);
  const upcoming = upcomingMeetings(meetings);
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
      setReportDay(res.data.report_day || "");

      // Load reports
      const reportsRes = await api.get("/reports", {
        headers: { Authorization: `Bearer ${token}` }
      });
      setReports(reportsRes.data);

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

  const submitReview = async (e) => {
    e.preventDefault();
    const saved = await handleUpdateReport(review.id, "reviewed", review.feedback.trim());
    if (saved) setReview(null); // on an error, keep what the mentor typed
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

  const handleOpenReport = async (report) => {
    try {
      await openReport(report);
    } catch (err) {
      showError("Could not open this report");
    }
  };

  const handleAddSlot = async (e) => {
    e.preventDefault();
    try {
      const res = await api.post("/availability", availabilityForm, {
        headers: { Authorization: `Bearer ${token}` }
      });
      setSuccess(res.data.message);
      setAvailabilityForm({ ...availabilityForm, day: "", start_time: "", end_time: "", location: "" });
      loadData();
      setTimeout(() => setSuccess(""), 3000);
    } catch (err) {
      setError(err.response?.data?.error || "Failed to add slot");
      setTimeout(() => setError(""), 3000);
    }
  };

  const saveReportDay = async (date) => {
    try {
      await api.put("/mentors/report-day", { date: date || null });
      setMentor((current) => ({ ...current, report_day: date || null }));
      setReportDay(date);
      setSuccess(date ? "Your students can submit all their progress reports on that day" : "Date removed");
      setTimeout(() => setSuccess(""), 3000);
    } catch (err) {
      showError(err.response?.data?.error || "Could not save the date");
    }
  };

  const handleSignReport = async (report) => {
    try {
      const message = await signReport(report);
      if (!message) return;
      setReview(null);
      setSuccess(message);
      loadData();
      setTimeout(() => setSuccess(""), 3000);
    } catch (err) {
      setError(err.response?.data?.error || "Could not sign this report");
      setTimeout(() => setError(""), 3000);
    }
  };

  const handleUpdateReport = async (reportId, status, feedback) => {
    try {
      await api.put(`/reports/${reportId}`, {
        status,
        feedback
      }, {
        headers: { Authorization: `Bearer ${token}` }
      });
      setSuccess("Report updated successfully!");
      loadData();
      setTimeout(() => setSuccess(""), 3000);
      return true;
    } catch (err) {
      setError(err.response?.data?.error || "Failed to update report");
      setTimeout(() => setError(""), 3000);
      return false;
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
                  <span className="stat-value">{stats.activeProjects} / {stats.maxProjects}</span>
                </div>
                <div className="stat-item">
                  <span className="stat-label">Time Slots Added:</span>
                  <span className="stat-value">{slots.length} / {stats.totalSlots}</span>
                </div>
                <div className="stat-item">
                  <span className="stat-label">Time Slots Booked:</span>
                  <span className="stat-value">{stats.bookedSlots}</span>
                </div>
              </div>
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
                        <td>{m.student_name}<br /><small>{m.student_email}</small></td>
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
              <form
                className="report-day"
                onSubmit={(e) => {
                  e.preventDefault();
                  saveReportDay(reportDay);
                }}
              >
                <label>
                  Day for submitting all progress reports together:{" "}
                  <input type="date" value={reportDay} onChange={(e) => setReportDay(e.target.value)} required />
                </label>{" "}
                <button type="submit" className="review-btn" disabled={!reportDay || reportDay === mentor.report_day}>Save</button>{" "}
                {mentor.report_day && (
                  <button type="button" className="review-btn" onClick={() => saveReportDay("")}>Remove</button>
                )}
                <p className="feedback-text">
                  On other days, students have to wait a week between two weekly progress reports.
                </p>
              </form>
              {reports.length === 0 ? (
                <p className="empty">No reports submitted yet</p>
              ) : (
                <table className="reports-table">
                  <thead>
                    <tr>
                      <th>Title</th>
                      <th>Student</th>
                      <th>Semester</th>
                      <th>Report</th>
                      <th>Status</th>
                      <th>Submitted</th>
                      <th>Signatures</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reports.map((report) => (
                      <React.Fragment key={report.id}>
                      <tr>
                        <td>{report.title}</td>
                        <td>{(report.student_signatures || []).map((s) => s.name).join(", ") || report.student_name}</td>
                        <td>{report.semester || "-"}</td>
                        <td>{reportLabel(report)}</td>
                        <td>
                          {report.status}
                          {report.feedback && <div className="feedback-text">{report.feedback}</div>}
                        </td>
                        <td>{new Date(report.submitted_at).toLocaleDateString()}</td>
                        <td><Signatures report={report} /></td>
                        <td>
                          <button onClick={() => handleOpenReport(report)} className="review-btn">
                            View
                          </button>{" "}
                          {!report.mentor_signed_at && (
                            <>
                              {!report.hod_signed_at && (
                                <button
                                  onClick={() => setReview({ id: report.id, feedback: report.feedback || "" })}
                                  className="review-btn"
                                >
                                  {report.status === "reviewed" ? "Edit Review" : "Review"}
                                </button>
                              )}{" "}
                              {waitsForMentor(report) && (
                                <button onClick={() => handleSignReport(report)} className="review-btn">Sign</button>
                              )}
                            </>
                          )}
                        </td>
                      </tr>
                      {review?.id === report.id && (
                        <tr>
                          <td colSpan="8">
                            <form onSubmit={submitReview} className="review-form">
                              <textarea
                                value={review.feedback}
                                onChange={(e) => setReview({ ...review, feedback: e.target.value })}
                                placeholder={`Write your feedback for ${report.student_name}`}
                                rows="4"
                                autoFocus
                                required
                              />
                              <div>
                                <button type="submit" className="review-btn" disabled={!review.feedback.trim()}>
                                  Save Review
                                </button>{" "}
                                <button type="button" className="review-btn" onClick={() => setReview(null)}>
                                  Close
                                </button>
                              </div>
                            </form>
                          </td>
                        </tr>
                      )}
                      </React.Fragment>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}

        {activeTab === "availability" && (
          <div className="overview-section">
            <h2>My Availability</h2>

            <div className="info-card">
              <h3>Add Free Time</h3>
              <p>
                Enter when you are free, between 9:00 AM and 6:00 PM. It is divided into short
                meetings automatically, and repeats every week.
              </p>
              <form onSubmit={handleAddSlot} className="add-slot">
                <select
                  value={availabilityForm.day}
                  onChange={(e) => setAvailabilityForm({ ...availabilityForm, day: e.target.value })}
                  required
                >
                  <option value="">Select Day</option>
                  <option value="Monday">Monday</option>
                  <option value="Tuesday">Tuesday</option>
                  <option value="Wednesday">Wednesday</option>
                  <option value="Thursday">Thursday</option>
                  <option value="Friday">Friday</option>
                  <option value="Saturday">Saturday</option>
                  <option value="Sunday">Sunday</option>
                </select>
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
                <button type="submit" disabled={slots.length >= stats.totalSlots}>Add Slots</button>
              </form>
              {newSlots.length > 0 && (
                <p>
                  <strong>This adds {newSlots.length} slot{newSlots.length > 1 ? "s" : ""}:</strong> {newSlots.join(", ")}
                </p>
              )}
            </div>

            <div className="info-card">
              <h3>My Time Slots ({slots.length} / {stats.totalSlots})</h3>
              {slots.length === 0 ? (
                <p className="empty">You have not added any time slots yet</p>
              ) : (
                <table className="reports-table">
                  <thead>
                    <tr>
                      <th>Day</th>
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
                        <td>{slot.day}</td>
                        <td>{formatTime(slot.start_time)} - {formatTime(slot.end_time)}</td>
                        <td>{slot.location || "-"}</td>
                        <td><span className={`slot-${slot.status}`}>{slot.status}</span></td>
                        <td>
                          {slot.meeting_id ? <>{slot.student_name}<br /><small>{formatDate(slot.meeting_date)}</small></> : "-"}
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
              <p><strong>Projects:</strong> {stats.activeProjects} out of {stats.maxProjects}</p>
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
