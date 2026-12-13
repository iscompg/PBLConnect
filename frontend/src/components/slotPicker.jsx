import React, { useState } from "react";
import { bookingWeek, formatDate, formatTime, weekName } from "../utils/meetings";

// "2026-12-14" -> { day: "Mon", date: "14 Dec" }
const shortDate = (date) => {
  const value = new Date(`${date}T00:00`);
  return {
    day: value.toLocaleDateString("en-GB", { weekday: "short" }),
    date: value.toLocaleDateString("en-GB", { day: "numeric", month: "short" })
  };
};

// The dates from first to last, as "2026-12-14"
const datesBetween = (first, last) => {
  const dates = [];
  const day = new Date(`${first}T12:00Z`);
  while (day.toISOString().slice(0, 10) <= last) {
    dates.push(day.toISOString().slice(0, 10));
    day.setUTCDate(day.getUTCDate() + 1);
  }
  return dates;
};

// First choose a day when the whole group is free, then one of its times.
// `slots` are the mentor's free slots, with can_book and week_full.
export default function SlotPicker({ slots, onBook }) {
  const [chosen, setChosen] = useState("");
  const { first, last } = bookingWeek();

  if (slots.length === 0) return <p className="empty">Your mentor has no free slots {weekName()} yet</p>;
  if (slots.some((s) => s.week_full)) return <p className="empty">Your mentor already has 7 meetings with your semester {weekName()}.</p>;
  if (!slots.some((s) => s.can_book)) return <p>Your group already has its meeting {weekName()}.</p>;

  const onDay = (date) => slots.filter((s) => s.slot_date === date && s.can_book);
  return (
    <>
      <p>Choose a day when everyone in your group is free:</p>
      <div className="slot-days">
        {datesBetween(first, last).map((date) => {
          const { day, date: label } = shortDate(date);
          const count = onDay(date).length;
          return (
            <button
              key={date}
              type="button"
              className={chosen === date ? "active" : ""}
              aria-pressed={chosen === date}
              disabled={count === 0}
              onClick={() => setChosen(date)}
            >
              <strong>{day}</strong>
              {label}
              <small>{count === 0 ? "none" : `${count} free`}</small>
            </button>
          );
        })}
      </div>
      {onDay(chosen).length > 0 && (
        <div className="slots-list">
          <h4>{formatDate(chosen)}</h4>
          {onDay(chosen).map((slot) => (
            <div key={slot.id} className="slot-card">
              <p><strong>Time:</strong> {formatTime(slot.start_time)} - {formatTime(slot.end_time)}</p>
              {slot.location && <p><strong>Location:</strong> {slot.location}</p>}
              <button onClick={() => onBook(slot.id)} className="book-btn">Book This Slot</button>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
