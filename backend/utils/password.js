// The rules every new password must follow. Returns what is missing, or null.
// The same rules are listed in frontend/src/components/passwordRules.jsx
export const passwordProblem = (password) => {
  if (password.length < 8) return "Password must be at least 8 characters";
  if (!/[A-Z]/.test(password)) return "Password must contain at least one uppercase letter";
  if (!/[a-z]/.test(password)) return "Password must contain at least one lowercase letter";
  if (!/[0-9]/.test(password)) return "Password must contain at least one number";
  if (!/[^A-Za-z0-9\s]/.test(password)) return "Password must contain at least one special character, such as @ or #";
  return null;
};
