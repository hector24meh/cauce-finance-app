import { describe, expect, it } from "vitest";
import { parseMoney, percentChange, roundMoney, safeDivide, splitEvenly, sum, toDecimal } from "@/lib/money";
import { formatMoney, formatPercent } from "@/lib/format";

describe("money", () => {
  it("suma sin errores de punto flotante", () => {
    expect(sum(["0.1", "0.2"]).toFixed(2)).toBe("0.30");
    expect(sum(Array.from({ length: 1000 }, () => "0.01")).toFixed(2)).toBe("10.00");
  });

  it("redondea half-up a centavos", () => {
    expect(roundMoney("2.005").toFixed(2)).toBe("2.01");
    expect(roundMoney("-2.005").toFixed(2)).toBe("-2.01");
    expect(roundMoney("1.004").toFixed(2)).toBe("1.00");
  });

  it("divide sin generar Infinity ni NaN", () => {
    expect(safeDivide(10, 0)).toBeNull();
    expect(safeDivide(10, 4)?.toString()).toBe("2.5");
    expect(percentChange(100, 0)).toBeNull();
    expect(percentChange(50, 100)?.toNumber()).toBe(-50);
    expect(percentChange(-50, -100)?.toNumber()).toBe(50);
  });

  it("reparte montos de forma exacta", () => {
    const parts = splitEvenly("1000.00", 3);
    expect(parts.map((p) => p.toFixed(2))).toEqual(["333.33", "333.33", "333.34"]);
    expect(sum(parts).toFixed(2)).toBe("1000.00");
    expect(() => splitEvenly(10, 0)).toThrow();
  });

  it("parsea formatos comunes de estados de cuenta", () => {
    expect(parseMoney("$1,234.50")?.toFixed(2)).toBe("1234.50");
    expect(parseMoney("1.234,50")?.toFixed(2)).toBe("1234.50");
    expect(parseMoney("12,5")?.toFixed(2)).toBe("12.50");
    expect(parseMoney("1,234")?.toFixed(2)).toBe("1234.00");
    expect(parseMoney("(120.00)")?.toFixed(2)).toBe("-120.00");
    expect(parseMoney("-45")?.toFixed(2)).toBe("-45.00");
    expect(parseMoney("45.00-")?.toFixed(2)).toBe("-45.00");
    expect(parseMoney("abc")).toBeNull();
    expect(parseMoney("")).toBeNull();
  });

  it("rechaza números no finitos", () => {
    expect(() => toDecimal(Number.NaN)).toThrow();
  });
});

describe("format", () => {
  it("formatea en es-MX con código de moneda", () => {
    expect(formatMoney("1000", { code: true })).toBe("$1,000.00 MXN");
    expect(formatMoney("-1234567.891")).toBe("−$1,234,567.89");
    expect(formatMoney("12.3", { signed: true })).toBe("+$12.30");
    expect(formatMoney("0")).toBe("$0.00");
    expect(formatMoney("99999999999.99")).toBe("$99,999,999,999.99");
  });
  it("formatea porcentajes y nulos", () => {
    expect(formatPercent(null)).toBe("—");
    expect(formatPercent("12.345")).toBe("12.3%");
    expect(formatPercent("-3", { signed: true })).toBe("−3.0%");
  });
});
