import { afterEach, describe, expect, setSystemTime, test } from "bun:test";
import { formatDay, formatLastUsed } from "./dates";

afterEach(() => {
  setSystemTime();
});

describe("date display helpers", () => {
  test("formats current-year and earlier-year dates and relative last-used timestamps", () => {
    const now = new Date(2026, 11, 20, 12, 4, 0);
    setSystemTime(now);

    const sameYearIso = new Date(2026, 11, 20, 10, 0, 0).toISOString();
    const earlierYearIso = new Date(2025, 11, 20, 10, 0, 0).toISOString();
    const fourMinutesBackIso = new Date(now.getTime() - 4 * 60 * 1000).toISOString();

    expect(formatDay(sameYearIso)).toBe("20 Dec");
    expect(formatDay(earlierYearIso)).toBe("20 Dec 2025");
    expect(formatLastUsed(fourMinutesBackIso)).toBe("4 minutes ago");
    expect(formatLastUsed(null)).toBe("Never");
  });
});
