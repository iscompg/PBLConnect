// Creates made-up accounts for testing, so no real person's account is needed.
//
//   npm run test-accounts               creates them and prints a new password
//   npm run test-accounts -- --remove   removes them and everything they created
import bcrypt from "bcrypt";
import { randomInt } from "crypto";
import db, { query, withTransaction } from "../db.js";
import { PBL_SEMESTERS } from "../utils/semester.js";

const ACCOUNTS = [
  { email: "test.student1@example.com", name: "Test Student 1", role: "student", sno: 9001 },
  { email: "test.student2@example.com", name: "Test Student 2", role: "student", sno: 9002 },
  { email: "test.student3@example.com", name: "Test Student 3", role: "student", sno: 9003 },
  { email: "test.student4@example.com", name: "Test Student 4", role: "student", sno: 9004 },
  { email: "test.student5@example.com", name: "Test Student 5", role: "student", sno: 9005 },
  { email: "test.mentor1@example.com", name: "Test Mentor 1", role: "mentor", sno: 9001 },
  { email: "test.mentor2@example.com", name: "Test Mentor 2", role: "mentor", sno: 9002 },
];
const EMAILS = ACCOUNTS.map((a) => a.email);

const create = async () => {
  const password = `Test@${randomInt(100000, 1000000)}`;
  const hashed = await bcrypt.hash(password, 10);

  await withTransaction(async (tx) => {
    for (const { email, name, role, sno } of ACCOUNTS) {
      const [user] = await tx("SELECT id FROM users WHERE email = ?", [email]);
      if (user) {
        await tx("UPDATE users SET password = ?, is_activated = 1 WHERE id = ?", [hashed, user.id]);
        continue;
      }
      await tx("INSERT INTO users (user_name, email, password, role, is_activated) VALUES (?, ?, ?, ?, 1)", [name, email, hashed, role]);
      if (role === "mentor") {
        await tx("INSERT INTO aiml_mentors (sno, facultyname, specialization, Email) VALUES (?, ?, 'Testing', ?)", [sno, name, email]);
      } else {
        await tx(
          "INSERT INTO aiml_students (sno, registerationno, studentname, semester, section, Email) VALUES (?, ?, ?, ?, 'TEST', ?)",
          [sno, `TEST${sno}`, name, PBL_SEMESTERS[0], email]
        );
      }
    }
  });
  console.log(`Test accounts are ready. Password for all of them: ${password}\n`);
  EMAILS.forEach((email) => console.log(`  ${email}`));
};

const remove = async () => {
  // Their projects, meetings, reports and slots are removed by foreign keys
  await withTransaction(async (tx) => {
    await tx("DELETE FROM users WHERE email IN (?)", [EMAILS]);
    await tx("DELETE FROM aiml_students WHERE Email IN (?)", [EMAILS]);
    await tx("DELETE FROM aiml_mentors WHERE Email IN (?)", [EMAILS]);
  });
  console.log("Test accounts removed.");
};

try {
  await (process.argv.includes("--remove") ? remove() : create());
} catch (err) {
  console.error("Failed:", err.message);
  process.exitCode = 1;
} finally {
  db.end();
}
