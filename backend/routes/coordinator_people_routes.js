// coordinator_people_routes.js
// Add, change, delete and import students and mentors
import express from "express";
import multer from "multer";
import { query, withTransaction } from "../db.js";
import { authenticateToken, authorizeRole } from "../middleware/auth.js";
import { asyncHandler, HttpError } from "../utils/helpers.js";
import { KINDS, addPeople, checkPerson, deletePerson, existingEmails, updatePerson, usageOf } from "../utils/accounts.js";
import { readPeople } from "../utils/importFile.js";

const router = express.Router();
const KIND = "/:kind(students|mentors)";

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (req, file, cb) =>
    /\.(xlsx|csv)$/i.test(file.originalname) ? cb(null, true) : cb(new HttpError(400, "Only .xlsx and .csv files are allowed")),
});

router.use(KIND, authenticateToken, authorizeRole(["coordinator"]));

// Add one person
router.post(KIND, asyncHandler(async (req, res) => {
  const { kind } = req.params;
  const { person, problem } = checkPerson(kind, req.body);
  if (problem) throw new HttpError(400, problem);

  await withTransaction(async (tx) => {
    if ((await existingEmails(tx)).has(person.Email.toLowerCase())) {
      throw new HttpError(409, "An account with this email already exists");
    }
    await addPeople(tx, kind, [person]);
  });
  res.status(201).json({ message: `${person[KINDS[kind].nameColumn]} was added` });
}));

// Import a file. With preview=true nothing is saved, only the result is shown.
// People whose email already has an account are skipped, never changed.
router.post(`${KIND}/import`, upload.single("file"), asyncHandler(async (req, res) => {
  const { kind } = req.params;
  if (!req.file) throw new HttpError(400, "Choose a file first");
  const rows = await readPeople(req.file, KINDS[kind].columns);

  const result = await withTransaction(async (tx) => {
    const known = await existingEmails(tx);
    const inFile = new Set();
    const people = [];
    const problems = [];
    let skipped = 0;

    for (const { row, data } of rows) {
      const { person, problem } = checkPerson(kind, { ...data, semester: data.semester || req.body.semester });
      const email = person?.Email.toLowerCase();
      if (problem) problems.push({ row, problem });
      else if (inFile.has(email)) problems.push({ row, problem: `${person.Email} is in the file more than once` });
      else if (known.has(email)) skipped += 1;
      else people.push(person);
      if (email) inFile.add(email);
    }
    if (req.body.preview !== "true") await addPeople(tx, kind, people);
    return { added: people.length, skipped, problems };
  });
  res.json(result);
}));

// What would be deleted together with this person
router.get(`${KIND}/:sno/usage`, asyncHandler(async (req, res) => {
  res.json(await usageOf(query, req.params.kind, req.params.sno));
}));

// Change one person's details
router.put(`${KIND}/:sno`, asyncHandler(async (req, res) => {
  const { kind, sno } = req.params;
  const { person, problem } = checkPerson(kind, req.body, { allowArchived: true });
  if (problem) throw new HttpError(400, problem);
  await withTransaction((tx) => updatePerson(tx, kind, sno, person));
  res.json({ message: "Changes saved" });
}));

// Delete one person and everything that belongs to them
router.delete(`${KIND}/:sno`, asyncHandler(async (req, res) => {
  const { kind, sno } = req.params;
  await withTransaction((tx) => deletePerson(tx, kind, sno));
  res.json({ message: `${kind === "mentors" ? "Mentor" : "Student"} deleted` });
}));

export default router;
