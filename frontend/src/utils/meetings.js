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
