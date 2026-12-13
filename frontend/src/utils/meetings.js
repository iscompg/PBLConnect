// "10:00:00" -> "10:00"
export const formatTime = (time) => (time || "").slice(0, 5);

// "2026-12-14" -> "Mon, 14 Dec 2026"
export const formatDate = (date) =>
  new Date(`${date}T00:00`).toLocaleDateString("en-GB", {
    weekday: "short", day: "numeric", month: "short", year: "numeric"
  });

// Scheduled meetings from today onwards, soonest first
export const upcomingMeetings = (meetings) => {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return meetings
    .filter((m) => m.status === "scheduled" && new Date(`${m.meeting_date}T00:00`) >= today)
    .sort((a, b) => `${a.meeting_date}${a.meeting_time}`.localeCompare(`${b.meeting_date}${b.meeting_time}`));
};

// Preview of how the backend divides free time:
// ("10:00", "11:00", 20) -> ["10:00-10:20", "10:20-10:40", "10:40-11:00"]
export const divideTime = (start, end, minutes) => {
  if (!start || !end) return [];
  const toMinutes = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
  const toTime = (m) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  const parts = [];
  for (let from = toMinutes(start); from + minutes <= toMinutes(end); from += minutes) {
    parts.push(`${toTime(from)}-${toTime(from + minutes)}`);
  }
  return parts;
};

// The week that booking numbers are about: on Saturday and Sunday the next one
export const weekName = () => ([0, 6].includes(new Date().getDay()) ? "next week" : "this week");

// A Date -> "2026-12-14"
export const toDateString = (date) => {
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

// ("2026-12-14", 14) -> "2026-12-28"
export const addDays = (date, days) => {
  const day = new Date(`${date}T00:00`);
  day.setDate(day.getDate() + days);
  return toDateString(day);
};

// First and last date a mentor can give free time for: from today (or Monday,
// at the weekend) to Friday, as "2026-12-14"
export const bookingWeek = () => {
  const now = new Date();
  const day = now.getDay() || 7; // Sunday = 7
  const inDays = (n) => toDateString(new Date(now.getFullYear(), now.getMonth(), now.getDate() + n));
  return day > 5 ? { first: inDays(8 - day), last: inDays(12 - day) } : { first: inDays(0), last: inDays(5 - day) };
};
