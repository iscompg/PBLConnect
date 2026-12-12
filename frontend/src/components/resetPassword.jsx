import React, { useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import api from "../utils/api";
import PasswordRules from "./passwordRules";
import "./login.css";

export default function ResetPassword() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    if (password !== repeat) {
      setError("The two passwords are not the same");
      return;
    }
    try {
      const res = await api.post("/auth/reset-password", { token: params.get("token") || "", password });
      setMessage(res.data.message);
      setTimeout(() => navigate("/login"), 1500);
    } catch (err) {
      setError(err.response?.data?.error || "Could not change the password");
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-container">
        <h2>New Password</h2>
        <form onSubmit={handleSubmit} className="auth-form">
          <input
            type="password"
            placeholder="New Password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
          <input
            type="password"
            placeholder="Repeat New Password"
            value={repeat}
            onChange={(e) => setRepeat(e.target.value)}
            required
          />
          <PasswordRules password={password} />
          <button type="submit">Change Password</button>
        </form>
        {message && <p className="success-banner">{message}</p>}
        {error && <p className="error-banner">{error}</p>}
        <p className="auth-footer">
          <a href="/forgot-password" style={{ color: "#ff7b00", fontWeight: "bold" }}>Request a new link</a>
        </p>
      </div>
    </div>
  );
}
