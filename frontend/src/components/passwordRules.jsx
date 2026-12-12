import React from "react";

// Same rules as backend/utils/password.js
const RULES = [
  ["At least 8 characters", /.{8,}/],
  ["One uppercase letter (A-Z)", /[A-Z]/],
  ["One lowercase letter (a-z)", /[a-z]/],
  ["One number (0-9)", /[0-9]/],
  ["One special character (such as @ or #)", /[^A-Za-z0-9\s]/]
];

export default function PasswordRules({ password }) {
  return (
    <ul style={{ listStyle: "none", margin: 0, padding: 0, fontSize: "0.9rem", textAlign: "left" }}>
      {RULES.map(([label, pattern]) => {
        const met = pattern.test(password);
        return (
          <li key={label} style={{ color: met ? "#1e9c60" : "#777" }}>
            {met ? "✓" : "○"} {label}
          </li>
        );
      })}
    </ul>
  );
}
