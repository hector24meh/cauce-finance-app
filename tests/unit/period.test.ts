import { describe, expect, it } from "vitest";
import { parseISODate as d, toISODate } from "@/lib/dates";
import { resolvePeriod } from "@/lib/period";

const today = d("2026-03-18");

describe("filtros de periodo", () => {
  it("por defecto usa el mes actual y compara contra el anterior", () => {
    const p = resolvePeriod({}, today);
    expect([toISODate(p.from), toISODate(p.to)]).toEqual(["2026-03-01", "2026-03-31"]);
    expect([toISODate(p.previousFrom), toISODate(p.previousTo)]).toEqual(["2026-02-01", "2026-02-28"]);
    expect(toISODate(p.asOf)).toBe("2026-03-18");
  });

  it("enero compara contra diciembre del año anterior", () => {
    const p = resolvePeriod({ year: "2026", month: "1" }, today);
    expect(toISODate(p.previousFrom)).toBe("2025-12-01");
    expect(toISODate(p.asOf)).toBe("2026-01-31");
  });

  it("año completo y rango personalizado", () => {
    const y = resolvePeriod({ year: "2025", month: "all" }, today);
    expect([toISODate(y.from), toISODate(y.to), toISODate(y.previousFrom)]).toEqual(["2025-01-01", "2025-12-31", "2024-01-01"]);
    const r = resolvePeriod({ from: "2026-01-10", to: "2026-01-19" }, today);
    expect([toISODate(r.previousFrom), toISODate(r.previousTo)]).toEqual(["2025-12-31", "2026-01-09"]);
  });

  it("ignora parámetros inválidos", () => {
    const p = resolvePeriod({ year: "abc", month: "13", from: "2026-02-30", to: "x", accountId: "'; drop" }, today);
    expect(p.kind).toBe("month");
    expect(p.accountId).toBeUndefined();
  });
});
