import React, { useState } from "react";
import api from "../utils/api";
import "./login.css";

export default function ForgotPassword() {
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setMessage("");
    try {
      const res = await api.post("/auth/forgot-password", { email });
      setMessage(res.data.message);
    } catch (err) {
      setError(err.response?.data?.error || "Could not send the reset link");
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-container">
        <h2>Forgot Password</h2>
        <form onSubmit={handleSubmit} className="auth-form">
          <input
            type="email"
            placeholder="University Email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
          <button type="submit">Send Reset Link</button>
        </form>
        {message && <p className="success-banner">{message}</p>}
        {error && <p className="error-banner">{error}</p>}
        <p className="auth-footer">
          <a href="/login" style={{ color: "#ff7b00", fontWeight: "bold" }}>Back to login</a>
        </p>
      </div>
    </div>
  );
}
