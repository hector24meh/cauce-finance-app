import { describe, expect, it } from "vitest";
import { parseISODate as d, toISODate } from "@/lib/dates";
import { daysToCover, inferPayFrequency, nextPayDate, payDays, previousPayDate } from "@/lib/finance/pay-cycle";

const dates = (...iso: string[]) => iso.map(d);

describe("ciclo de nómina", () => {
  it("infiere la periodicidad de los depósitos", () => {
    expect(inferPayFrequency(dates("2026-11-27", "2026-12-04", "2026-12-11", "2026-12-18"))).toBe("WEEKLY");
    expect(inferPayFrequency(dates("2026-11-06", "2026-11-20", "2026-12-04", "2026-12-18"))).toBe("BIWEEKLY");
    expect(inferPayFrequency(dates("2026-10-31", "2026-11-15", "2026-11-30", "2026-12-15"))).toBe("SEMIMONTHLY");
    expect(inferPayFrequency(dates("2026-09-30", "2026-10-30", "2026-11-30"))).toBe("MONTHLY");
    // Con menos de 3 pagos no se adivina.
    expect(inferPayFrequency(dates("2026-11-30", "2026-12-15"))).toBeNull();
  });

  it("une depósitos del mismo pago (p. ej. nómina partida o adelantada)", () => {
    expect(payDays(dates("2026-12-15", "2026-12-14", "2026-11-30")).map(toISODate)).toEqual(["2026-11-30", "2026-12-15"]);
  });

  it("calcula la siguiente y la anterior fecha de pago", () => {
    expect(toISODate(nextPayDate(d("2026-12-18"), "WEEKLY", d("2026-12-30")))).toBe("2027-01-01");
    expect(toISODate(nextPayDate(d("2026-12-18"), "BIWEEKLY", d("2026-12-30")))).toBe("2027-01-01");
    expect(toISODate(nextPayDate(d("2026-12-15"), "SEMIMONTHLY", d("2026-12-30")))).toBe("2026-12-31");
    expect(toISODate(nextPayDate(d("2026-12-31"), "SEMIMONTHLY", d("2026-12-31")))).toBe("2027-01-15");
    expect(toISODate(nextPayDate(d("2026-01-31"), "MONTHLY", d("2026-02-10")))).toBe("2026-02-28");
    expect(toISODate(previousPayDate(d("2027-01-15"), "SEMIMONTHLY"))).toBe("2026-12-31");
    expect(toISODate(previousPayDate(d("2026-12-31"), "SEMIMONTHLY"))).toBe("2026-12-15");
  });

  it("cuenta los días que debe alcanzar el dinero (al menos 1)", () => {
    expect(daysToCover(d("2026-12-20"), d("2026-12-31"))).toBe(11);
    expect(daysToCover(d("2026-12-30"), d("2026-12-31"))).toBe(1);
  });
});

describe("fechas del asistente de nómina", () => {
  it("calcula el siguiente día de pago (hoy incluido) y ajusta meses cortos", async () => {
    const { nextMonthDay, nextSemimonthlyDay, nextWeekday } = await import("@/lib/finance/pay-cycle");
    expect(toISODate(nextWeekday(d("2026-12-30"), 5))).toBe("2027-01-01"); // miércoles → viernes
    expect(toISODate(nextWeekday(d("2027-01-01"), 5))).toBe("2027-01-01"); // hoy es viernes
    expect(toISODate(nextMonthDay(d("2027-02-10"), 31))).toBe("2027-02-28");
    expect(toISODate(nextMonthDay(d("2027-01-20"), 15))).toBe("2027-02-15");
    expect(toISODate(nextSemimonthlyDay(d("2027-02-16"), [15, 31]))).toBe("2027-02-28");
    expect(toISODate(nextSemimonthlyDay(d("2027-01-26"), [10, 25]))).toBe("2027-02-10");
  });
});
