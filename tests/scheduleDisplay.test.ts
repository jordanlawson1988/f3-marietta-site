import { test } from "node:test";
import { strict as assert } from "node:assert";
import {
  aoAnchorId,
  aoCardId,
  dayCode,
  formatStartTime,
  groupWorkoutsByAo,
  scheduleKickerIntro,
  sessionLines,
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
  // One per schedule row: the search index keeps a document per AO and day.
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
    "Weekdays start at 5:30am, Saturdays at 5:30am. ",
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
    "Weekdays start at 5:15am–5:45am, Saturdays at 6:00am–6:30am. ",
  );
});

test("scheduleKickerIntro ignores other regions", () => {
  const rows = [
    row("marietta", 2, "05:30:00"),
    row("west-cobb", 5, "05:15:00"),
    row("west-cobb", 6, "06:30:00"),
  ];
  assert.equal(scheduleKickerIntro(rows), "Weekdays start at 5:30am. ");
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

// One card per AO. /workouts used to print a card per schedule row, so an AO
// that meets twice a week took two cards with the same name and address.
type Sched = { ao_name: string; region_slug: string; address: string; day_of_week: number; start_time: string; workout_type: string };
const sched = (ao_name: string, day_of_week: number, start_time = "05:30:00", workout_type = "Bootcamp", address = "1 Main St", region_slug = "marietta"): Sched => ({
  ao_name, region_slug, address, day_of_week, start_time, workout_type,
});

test("aoCardId names the AO alone", () => {
  assert.equal(aoCardId("The Battlefield"), "ao-the-battlefield");
  assert.equal(aoCardId("Crazy 8's"), "ao-crazy-8-s");
});

test("an AO that meets on two days is one card with both days", () => {
  const groups = groupWorkoutsByAo([sched("The Battlefield", 4), sched("Kenmo", 3, "05:30:00", "Ruck", "2 Oak St"), sched("The Battlefield", 2)]);
  assert.deepEqual(groups.map((g) => g.id), ["ao-the-battlefield", "ao-kenmo"]);
  assert.deepEqual(groups[0].sessions.map((s) => s.day_of_week), [2, 4]);
  assert.equal(groups[0].first.ao_name, "The Battlefield");
});

test("cards come in the order of the week", () => {
  const groups = groupWorkoutsByAo([sched("Germantown", 6, "06:00:00", "Running", "3 Park Sq"), sched("Kenmo", 3, "05:30:00", "Ruck", "2 Oak St"), sched("The Battlefield", 2)]);
  assert.deepEqual(groups.map((g) => g.first.ao_name), ["The Battlefield", "Kenmo", "Germantown"]);
});

test("two regions can each have an AO of the same name, with different card ids", () => {
  const groups = groupWorkoutsByAo([sched("The Forge", 1), sched("The Forge", 1, "05:30:00", "Bootcamp", "9 Other Rd", "west-cobb")]);
  assert.equal(groups.length, 2);
  assert.deepEqual(groups.map((g) => g.id), ["ao-the-forge", "ao-the-forge-2"]);
});

test("a second list on the page keeps clear of the first list's ids", () => {
  // /workouts lists Marietta, then nearby regions. The TopBar links to
  // "ao-<name>", and that has to be Marietta's card whatever nearby holds.
  const home = groupWorkoutsByAo([sched("The Forge", 4)]);
  const nearby = groupWorkoutsByAo([sched("The Forge", 1, "05:30:00", "Bootcamp", "9 Other Rd", "west-cobb")], home.map((g) => g.id));
  assert.equal(home[0].id, "ao-the-forge");
  assert.equal(nearby[0].id, "ao-the-forge-2");
});

test("one AO at two addresses stays two cards", () => {
  const groups = groupWorkoutsByAo([sched("Black Ops", 5, "05:30:00", "Ruck", "1 Main St"), sched("Black Ops", 6, "06:00:00", "Ruck", "77 Hill Rd")]);
  assert.equal(groups.length, 2);
  assert.equal(new Set(groups.map((g) => g.id)).size, 2);
});

test("days that share a time and type print on one line", () => {
  const [battlefield] = groupWorkoutsByAo([sched("The Battlefield", 2), sched("The Battlefield", 4)]);
  assert.deepEqual(sessionLines(battlefield.sessions), [{ days: "TUE, THU", time: "5:30am", type: "Bootcamp" }]);
});

test("a different time or type gets its own line", () => {
  const [ao] = groupWorkoutsByAo([sched("Kenmo", 3, "05:30:00", "Ruck"), sched("Kenmo", 6, "06:00:00", "Ruck"), sched("Kenmo", 1, "05:30:00", "Running")]);
  assert.deepEqual(sessionLines(ao.sessions), [
    { days: "MON", time: "5:30am", type: "Running" },
    { days: "WED", time: "5:30am", type: "Ruck" },
    { days: "SAT", time: "6:00am", type: "Ruck" },
  ]);
});
