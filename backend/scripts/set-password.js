// Sets a new password for any account, including the coordinator, when the old
// one is forgotten. Passwords are stored scrambled (hashed), so they can't be
// read from the database or typed into it directly.
//
//   npm run set-password -- someone@example.com
import bcrypt from "bcrypt";
import readline from "readline";
import { Writable } from "stream";
import db, { query } from "../db.js";
import { passwordProblem } from "../utils/password.js";

// Asks without showing what is typed
const silent = new Writable({ write: (chunk, encoding, done) => done() });
const rl = readline.createInterface({ input: process.stdin, output: silent, terminal: process.stdin.isTTY });
const lines = rl[Symbol.asyncIterator]();
const ask = async (question) => {
  process.stdout.write(question);
  const { value = "" } = await lines.next();
  process.stdout.write("\n");
  return value;
};

try {
  const email = process.argv[2];
  if (!email) throw new Error("Usage: npm run set-password -- email");
  const [user] = await query("SELECT id, role FROM users WHERE email = ?", [email]);
  if (!user) throw new Error(`No account with the email ${email}`);

  console.log(`Setting a new password for ${email} (${user.role}). What you type stays hidden.`);
  const password = await ask("New password: ");
  const problem = passwordProblem(password);
  if (problem) throw new Error(problem);
  if ((await ask("Repeat it: ")) !== password) throw new Error("The two passwords are not the same");

  await query("UPDATE users SET password = ?, is_activated = 1 WHERE id = ?", [await bcrypt.hash(password, 10), user.id]);
  console.log("Password changed. You can log in now.");
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
} finally {
  rl.close();
  db.end();
}
