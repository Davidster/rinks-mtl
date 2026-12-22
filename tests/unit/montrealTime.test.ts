import assert from "node:assert/strict";
import { test } from "node:test";
import { fromMontrealTime } from "../../src/parsers/montrealTime.js";

test("converts Montreal's clock to the right moment", () => {
  const cases = [
    [[2026, 0, 15, 12, 0], "2026-01-15T17:00:00.000Z"], // Winter: 5 hours behind UTC
    [[2026, 6, 15, 12, 0], "2026-07-15T16:00:00.000Z"], // Summer: 4 hours behind
    [[2026, 11, 31, 23, 59], "2027-01-01T04:59:00.000Z"],
    [[2028, 1, 29, 8, 30], "2028-02-29T13:30:00.000Z"],
    // Clocks went forward on March 8, 2026 at 2:00, and back on November 1 at 2:00
    [[2026, 2, 8, 1, 59], "2026-03-08T06:59:00.000Z"],
    [[2026, 2, 8, 3, 0], "2026-03-08T07:00:00.000Z"],
    [[2026, 9, 31, 23, 0], "2026-11-01T03:00:00.000Z"],
    [[2026, 10, 1, 3, 0], "2026-11-01T08:00:00.000Z"],
  ] as const;
  for (const [[year, month, day, hour, minute], expected] of cases) {
    assert.equal(fromMontrealTime(year, month, day, hour, minute).toISOString(), expected);
  }
});

test("agrees with the time zone database at every hour of a year", () => {
  const clock = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Toronto",
    dateStyle: "short",
    timeStyle: "short",
    hourCycle: "h23",
  });
  for (let hour = 0; hour < 365 * 24; hour++) {
    const date = new Date(Date.UTC(2026, 0, 1, hour, 30));
    const [year = 0, month = 0, day = 0, hours = 0, minutes = 0] =
      clock.format(date).match(/\d+/g)?.map(Number) ?? [];
    const converted = fromMontrealTime(year, month - 1, day, hours, minutes);
    // 1:30 happens twice when the clocks go back, so one of the two is an hour off
    const isRepeated = month === 11 && day === 1 && hours === 1;
    if (!isRepeated) {
      assert.equal(converted.toISOString(), date.toISOString());
    }
  }
});
