import { describe, expect, it } from "vitest";
import {
  addMonths,
  clampedDate,
  isValidISODate,
  monthKeysBetween,
  parseISODate,
  previousMonth,
  toISODate,
  todayInTimeZone,
} from "@/lib/dates";
import { occurrenceAt, occurrencesBetween } from "@/lib/finance/recurrence";

const d = parseISODate;

describe("dates", () => {
  it("valida fechas calendario", () => {
    expect(isValidISODate("2024-02-29")).toBe(true);
    expect(isValidISODate("2025-02-29")).toBe(false);
    expect(isValidISODate("2025-13-01")).toBe(false);
  });

  it("ajusta al último día en meses cortos", () => {
    expect(toISODate(addMonths(d("2025-01-31"), 1))).toBe("2025-02-28");
    expect(toISODate(addMonths(d("2024-01-31"), 1))).toBe("2024-02-29");
    expect(toISODate(clampedDate(2025, 13, 31))).toBe("2026-01-31");
    expect(toISODate(clampedDate(2025, 0, 15))).toBe("2024-12-15");
  });

  it("maneja el cambio de año", () => {
    expect(previousMonth(2026, 1)).toEqual({ year: 2025, month: 12 });
    expect(monthKeysBetween(d("2025-11-10"), d("2026-02-01"))).toEqual(["2025-11", "2025-12", "2026-01", "2026-02"]);
  });

  it("calcula 'hoy' en la zona horaria del usuario", () => {
    // 2026-01-01 03:00 UTC es todavía 31 de diciembre en Ciudad de México (UTC−6).
    const now = new Date("2026-01-01T03:00:00Z");
    expect(toISODate(todayInTimeZone("America/Mexico_City", now))).toBe("2025-12-31");
    expect(toISODate(todayInTimeZone("UTC", now))).toBe("2026-01-01");
  });
});

describe("recurrence", () => {
  it("no deriva el día en mensualidades del 31", () => {
    const start = d("2025-01-31");
    expect([0, 1, 2, 3].map((i) => toISODate(occurrenceAt(start, "MONTHLY", i)))).toEqual([
      "2025-01-31",
      "2025-02-28",
      "2025-03-31",
      "2025-04-30",
    ]);
  });

  it("genera quincenas 15 y fin de mes", () => {
    const start = d("2025-01-15");
    expect([0, 1, 2, 3].map((i) => toISODate(occurrenceAt(start, "SEMIMONTHLY", i)))).toEqual([
      "2025-01-15",
      "2025-01-31",
      "2025-02-15",
      "2025-02-28",
    ]);
    expect(toISODate(occurrenceAt(d("2025-01-20"), "SEMIMONTHLY", 0))).toBe("2025-01-31");
  });

  it("respeta fechas de fin y rango", () => {
    const occ = occurrencesBetween(
      { startDate: d("2025-01-05"), endDate: d("2025-03-05"), frequency: "MONTHLY" },
      d("2025-02-01"),
      d("2025-12-31"),
    );
    expect(occ.map(toISODate)).toEqual(["2025-02-05", "2025-03-05"]);
  });
});

describe("quincenas con días propios", () => {
  it("10 y 25, y 15 y fin de mes en febrero", async () => {
    const { occurrencesBetween } = await import("@/lib/finance/recurrence");
    const { parseISODate, toISODate } = await import("@/lib/dates");
    const r = { startDate: parseISODate("2027-01-10"), frequency: "SEMIMONTHLY" as const, monthDays: [10, 25] };
    expect(occurrencesBetween(r, parseISODate("2027-01-01"), parseISODate("2027-02-28")).map(toISODate)).toEqual(["2027-01-10", "2027-01-25", "2027-02-10", "2027-02-25"]);
    const def = { startDate: parseISODate("2027-01-31"), frequency: "SEMIMONTHLY" as const, monthDays: [15, 31] };
    expect(occurrencesBetween(def, parseISODate("2027-01-01"), parseISODate("2027-03-01")).map(toISODate)).toEqual(["2027-01-31", "2027-02-15", "2027-02-28"]);
  });
});

describe("mensual con día fijo", () => {
  it("el día 31 se respeta después de febrero", async () => {
    const { occurrencesBetween } = await import("@/lib/finance/recurrence");
    const { parseISODate, toISODate } = await import("@/lib/dates");
    const r = { startDate: parseISODate("2027-02-28"), frequency: "MONTHLY" as const, monthDays: [31] };
    expect(occurrencesBetween(r, parseISODate("2027-02-01"), parseISODate("2027-05-31")).map(toISODate)).toEqual(["2027-02-28", "2027-03-31", "2027-04-30", "2027-05-31"]);
  });
});
