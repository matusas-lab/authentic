import {
  formatCalendarDate,
  formatCalendarDateTime,
  formatIsoDateString,
  formatTimeHHMM,
  toEthiopianDateParts,
  toGregorianDateParts,
} from "../date_formatter";

describe("date_formatter (kenat GC/EC)", () => {
  it("converts Ethiopian New Year (Sep 11, 2025 GC) to Meskerem 1, 2018 EC", () => {
    const gcDate = new Date(2025, 8, 11, 10, 15);
    expect(toEthiopianDateParts(gcDate)).toEqual({
      year: 2018,
      month: 1,
      day: 1,
    });

    const ecLabel = formatCalendarDate(gcDate, "ec");
    expect(ecLabel).toContain("Meskerem");
    expect(ecLabel).toContain("2018");
  });

  it("converts Pagume 6 leap-year date (Sep 10, 2023 GC) to Pagume 5, 2015 EC and round-trips to GC", () => {
    const gcDate = new Date(2023, 8, 10, 8, 0);
    const ec = toEthiopianDateParts(gcDate);
    expect(ec).toEqual({
      year: 2015,
      month: 13,
      day: 5,
    });
    expect(toGregorianDateParts(ec.year, ec.month, ec.day)).toEqual({
      year: 2023,
      month: 9,
      day: 10,
    });
  });

  it("formats GC dates using en-US short month format", () => {
    const date = new Date(2026, 10, 1, 14, 30);
    expect(formatCalendarDate(date, "gc")).toBe("Nov 1, 2026");
  });

  it("formats EC dates and date-times using kenat", () => {
    const date = new Date(2026, 10, 1, 14, 30);
    const ecDate = formatCalendarDate(date, "ec");
    expect(ecDate).toContain("Tikimt");
    expect(ecDate).toContain("2019");

    const ecDateTime = formatCalendarDateTime(date, "ec");
    expect(ecDateTime).toContain(ecDate);
    expect(ecDateTime).toContain("02:30");
  });

  it("returns Unknown for null date in formatCalendarDateTime", () => {
    expect(formatCalendarDateTime(null, "gc")).toBe("Unknown");
    expect(formatCalendarDateTime(null, "ec")).toBe("Unknown");
  });

  it("guards Invalid Date inputs without crashing Kenat or formatting helpers", () => {
    const invalidDate = new Date("not-a-valid-date");
    expect(formatCalendarDate(invalidDate, "gc")).toBe("Unknown");
    expect(formatCalendarDate(invalidDate, "ec")).toBe("Unknown");
    expect(formatCalendarDateTime(invalidDate, "gc")).toBe("Unknown");
    expect(formatCalendarDateTime(invalidDate, "ec")).toBe("Unknown");
    expect(formatTimeHHMM(invalidDate)).toBe("");
    expect(formatIsoDateString(invalidDate)).toBe("");
    expect(() => toEthiopianDateParts(invalidDate)).toThrow(RangeError);
  });
});
