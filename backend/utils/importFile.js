import { readSheet } from "read-excel-file/node";
import { HttpError } from "./helpers.js";

// Column titles people use in their files, without spaces and punctuation
const TITLES = {
  studentname: ["studentname", "name", "nameofstudent", "fullname"],
  facultyname: ["facultyname", "name", "mentorname", "nameoffaculty", "fullname"],
  registerationno: ["registerationno", "registrationno", "registrationnumber", "regno", "regnumber", "rollno"],
  Email: ["email", "emailid", "emailaddress", "mailid", "universityemail", "officialemail"],
  semester: ["semester", "sem", "currentsemester"],
  section: ["section", "sec"],
  batch: ["batch"],
  programcode: ["programcode", "program", "programme", "programmecode", "branch"],
  mobileno: ["mobileno", "mobile", "mobilenumber", "phone", "phoneno", "phonenumber", "contactno", "contact"],
  gender: ["gender", "sex"],
  mujid: ["mujid", "employeeid", "empid", "facultyid"],
  designation: ["designation"],
  specialization: ["specialization", "specialisation", "expertise", "domain"],
};

// Splits CSV text into rows of cells. Cells in quotes may contain commas and line breaks.
const parseCsv = (text) => {
  const rows = [[""]];
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const row = rows[rows.length - 1];
    const char = text[i];
    if (quoted) {
      if (char !== '"') row[row.length - 1] += char;
      else if (text[i + 1] === '"') row[row.length - 1] += text[++i];
      else quoted = false;
    } else if (char === '"') quoted = true;
    else if (char === ",") row.push("");
    else if (char === "\n") rows.push([""]);
    else if (char !== "\r") row[row.length - 1] += char;
  }
  return rows;
};

// Reads an .xlsx or .csv file into [{ row: 2, data: { studentname: "..." } }]
export const readPeople = async (file, columns) => {
  let cells;
  try {
    cells = /\.csv$/i.test(file.originalname)
      ? parseCsv(file.buffer.toString("utf8").replace(/^\uFEFF/, ""))
      : await readSheet(file.buffer);
  } catch {
    throw new HttpError(400, "This file could not be read. Save it as .xlsx or .csv and try again.");
  }
  const textRows = cells.map((row) => row.map((value) => String(value ?? "").trim()));

  // The titles may be below a heading, so look for the row that has "Email"
  let titles;
  const titleIndex = textRows.slice(0, 15).findIndex((row) => {
    const found = {};
    row.forEach((text, index) => {
      const title = text.toLowerCase().replace(/[^a-z]/g, "");
      const column = columns.find((name) => found[name] === undefined && TITLES[name].includes(title));
      if (column) found[column] = index;
    });
    if (found.Email !== undefined) titles = found;
    return titles;
  });
  if (!titles) throw new HttpError(400, "No \"Email\" column was found. Use the template to see the expected columns.");

  const people = [];
  textRows.slice(titleIndex + 1).forEach((row, i) => {
    const data = Object.fromEntries(Object.entries(titles).map(([column, index]) => [column, row[index] || ""]));
    if (Object.values(data).some(Boolean)) people.push({ row: titleIndex + 2 + i, data });
  });
  if (people.length === 0) throw new HttpError(400, "The file has no rows below the column titles");
  return people;
};
