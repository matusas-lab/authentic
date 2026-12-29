import Kenat, { toEC, toGC } from "kenat";
import type { AppCalendarMode } from "../providers/business_provider";
import { recordDiagnostic } from "./device_diagnostics";

export interface CalendarDateParts {
  readonly year: number;
  readonly month: number;
  readonly day: number;
}

function isValidDate(date: Date | null | undefined): date is Date {
  return date instanceof Date && !Number.isNaN(date.getTime());
}

function formatGregorianDate(date: Date): string {
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function toEthiopianDateParts(date: Date): CalendarDateParts {
  if (!isValidDate(date)) {
    throw new RangeError("Invalid date passed to toEthiopianDateParts.");
  }
  return toEC(date.getFullYear(), date.getMonth() + 1, date.getDate());
}

export function toGregorianDateParts(
  ethYear: number,
  ethMonth: number,
  ethDay: number,
): CalendarDateParts {
  return toGC(ethYear, ethMonth, ethDay);
}

export function formatCalendarDate(
  date: Date,
  calendarMode: AppCalendarMode = "gc",
): string {
  if (!isValidDate(date)) {
    return "Unknown";
  }

  if (calendarMode === "ec") {
    try {
      return new Kenat(date).format({
        calendar: "ethiopian",
        lang: "english",
      });
    } catch (error) {
      recordDiagnostic({
        category: "date_format",
        severity: "warn",
        code: "DATE_KENAT_FORMAT_ERROR",
        message: "Ethiopian calendar formatting failed; falling back to Gregorian.",
        error,
        context: { timestampMs: date.getTime() },
      });
      return formatGregorianDate(date);
    }
  }

  return formatGregorianDate(date);
}

export function formatCalendarDateTime(
  date: Date | null,
  calendarMode: AppCalendarMode = "gc",
): string {
  if (!isValidDate(date)) return "Unknown";

  if (calendarMode === "ec") {
    const ecDate = formatCalendarDate(date, "ec");
    const time = date.toLocaleTimeString("en-US", {
      hour: "2-digit",
      minute: "2-digit",
    });
    return `${ecDate}, ${time}`;
  }

  return date.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatTimeHHMM(date: Date | null): string {
  if (!isValidDate(date)) return "";
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");
  return `${hours}:${minutes}`;
}

export function parseIsoDateString(raw: string): Date | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return null;
  const parsed = new Date(`${trimmed}T00:00:00`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function formatIsoDateString(date: Date | null): string {
  if (!isValidDate(date)) return "";
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}
