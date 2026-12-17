import { test } from "node:test";
import { strict as assert } from "node:assert";
import { buildScheduleStartTimes, resolveStartTime } from "../src/lib/backblast/backblastSummaryLine";

test("active schedule rows beat inactive ones, regardless of time or order", () => {
  const rows = [
    { ao_name: "A", day_of_week: 2, start_time: "05:00:00", is_active: false },
    { ao_name: "A", day_of_week: 2, start_time: "05:30:00", is_active: true },
    { ao_name: "A", day_of_week: 4, start_time: "06:00:00", is_active: false },
  ];
  for (const r of [rows, [...rows].reverse()]) {
    const s = buildScheduleStartTimes(r);
    assert.equal(s.A[2], "05:30:00");
    assert.equal(s.A[4], "06:00:00", "inactive used when no active row exists");
  }
});

test("earliest wins among rows of equal activity; 0 and 7 normalize to Sunday", () => {
  const rows = [
    { ao_name: "S", day_of_week: 7, start_time: "08:00:00", is_active: true },
    { ao_name: "S", day_of_week: 0, start_time: "07:00:00", is_active: true },
  ];
  for (const r of [rows, [...rows].reverse()]) {
    const s = buildScheduleStartTimes(r);
    assert.deepEqual(Object.keys(s.S), ["0"]);
    assert.equal(s.S[0], "07:00:00");
    assert.equal(resolveStartTime({ event_time: null, ao_display_name: "S", event_date: "2026-12-13" }, s), "7:00 AM");
  }
});
