import { test } from "node:test";
import { strict as assert } from "node:assert";
import {
  aoAnchorId,
  dayCode,
  formatStartTime,
  scheduleKickerIntro,
  slugifyAo,
} from "../src/lib/workouts/scheduleDisplay";

type Row = { region_slug: string; day_of_week: number; start_time: string };
const row = (region_slug: string, day_of_week: number, start_time: string): Row => ({
  region_slug,
  day_of_week,
  start_time,
});

test("formatStartTime prints 12-hour lowercase times", () => {
  assert.equal(formatStartTime("05:30:00"), "5:30am");
  assert.equal(formatStartTime("06:00:00"), "6:00am");
  assert.equal(formatStartTime("00:15:00"), "12:15am");
  assert.equal(formatStartTime("12:00:00"), "12:00pm");
  assert.equal(formatStartTime("18:05:00"), "6:05pm");
});

test("dayCode maps ISO weekdays, Sunday as 7", () => {
  assert.equal(dayCode(1), "MON");
  assert.equal(dayCode(4), "THU");
  assert.equal(dayCode(6), "SAT");
  assert.equal(dayCode(7), "SUN");
});

test("slugifyAo lowercases, strips accents and punctuation", () => {
  assert.equal(slugifyAo("The Battlefield"), "the-battlefield");
  assert.equal(slugifyAo("Crazy 8's"), "crazy-8-s");
  assert.equal(slugifyAo("  Café Corner  "), "cafe-corner");
});

test("aoAnchorId names the AO and the day", () => {
  assert.equal(aoAnchorId("The Battlefield", 4), "ao-the-battlefield-thu");
  assert.equal(aoAnchorId("Germantown", 6), "ao-germantown-sat");
});

test("aoAnchorId differs for an AO that meets on two days", () => {
  // /workouts renders one card per schedule row. The Battlefield meets
  // Tuesday and Thursday, and both cards used to get id="ao-the-battlefield".
  assert.notEqual(aoAnchorId("The Battlefield", 2), aoAnchorId("The Battlefield", 4));
});

test("scheduleKickerIntro reads weekday and Saturday times from the Marietta rows", () => {
  const rows = [
    row("marietta", 2, "05:30:00"),
    row("marietta", 4, "05:30:00"),
    row("marietta", 6, "05:30:00"),
  ];
  assert.equal(
    scheduleKickerIntro(rows),
    "Weekdays kick off at 5:30am, Saturdays at 5:30am. ",
  );
});

test("scheduleKickerIntro prints a range when a group has more than one start time", () => {
  const rows = [
    row("marietta", 1, "05:15:00"),
    row("marietta", 3, "05:45:00"),
    row("marietta", 5, "05:30:00"),
    row("marietta", 6, "06:30:00"),
    row("marietta", 6, "06:00:00"),
  ];
  assert.equal(
    scheduleKickerIntro(rows),
    "Weekdays kick off at 5:15am–5:45am, Saturdays at 6:00am–6:30am. ",
  );
});

test("scheduleKickerIntro ignores other regions", () => {
  const rows = [
    row("marietta", 2, "05:30:00"),
    row("west-cobb", 5, "05:15:00"),
    row("west-cobb", 6, "06:30:00"),
  ];
  assert.equal(scheduleKickerIntro(rows), "Weekdays kick off at 5:30am. ");
});

test("scheduleKickerIntro leaves out a day group with no workouts", () => {
  assert.equal(
    scheduleKickerIntro([row("marietta", 6, "05:30:00")]),
    "Saturdays at 5:30am. ",
  );
});

test("scheduleKickerIntro is empty when the schedule is, so the caller's copy stands alone", () => {
  assert.equal(scheduleKickerIntro([]), "");
  assert.equal(scheduleKickerIntro([row("atlanta", 1, "05:45:00")]), "");
});
