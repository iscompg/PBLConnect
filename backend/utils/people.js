// SQL fragments that add names to rows which only hold users.id

export const joinStudent = (column) => `
  LEFT JOIN users su ON su.id = ${column}
  LEFT JOIN aiml_students st ON st.Email = su.email`;
export const STUDENT_NAME = "COALESCE(st.studentname, su.user_name) AS student_name";
export const STUDENT_DETAILS = `${STUDENT_NAME}, su.email AS student_email,
  st.registerationno AS student_registrationno, st.semester AS student_semester, st.section AS student_section`;

export const joinMentor = (column) => `
  LEFT JOIN users mu ON mu.id = ${column} AND mu.role = 'mentor'
  LEFT JOIN aiml_mentors me ON me.Email = mu.email`;
export const MENTOR_DETAILS =
  "COALESCE(me.facultyname, mu.user_name) AS mentor_name, mu.email AS mentor_email, me.sno AS mentor_sno";
