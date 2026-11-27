import { describe, expect, it } from "vitest";
import {
  formatCentsToBrlInput,
  MAX_DB_INTEGER_CENTS,
  numberReaisToCents,
  parseBrlCurrencyInput,
} from "@/lib/currency/brl-currency";
import { ProductInvariants } from "@/modules/retail/domain/product-invariants";
import { BillingInvariants } from "@/modules/billing/domain/billing-invariants";

describe("Monetário BRL — Parsing Inteiro, Formatação e Prevenção de Multiplicação", () => {
  it("formata centavos inteiros no padrão visual pt-BR sem perder casas decimais", () => {
    expect(formatCentsToBrlInput(0)).toBe("0,00");
    expect(formatCentsToBrlInput(1)).toBe("0,01");
    expect(formatCentsToBrlInput(600)).toBe("6,00");
    expect(formatCentsToBrlInput(6900)).toBe("69,00");
    expect(formatCentsToBrlInput(6990)).toBe("69,90");
    expect(formatCentsToBrlInput(9999)).toBe("99,99");
    expect(formatCentsToBrlInput(10000)).toBe("100,00");
    expect(formatCentsToBrlInput(150000)).toBe("1.500,00");
    expect(formatCentsToBrlInput(150050)).toBe("1.500,50");
    expect(formatCentsToBrlInput(null)).toBe("");
    expect(formatCentsToBrlInput(undefined)).toBe("");
  });

  it("aceita todos os casos canônicos de digitação da tabela de aceitação (§14)", () => {
    const cases: Array<[string, number, string]> = [
      ["6", 600, "6,00"],
      ["69", 6900, "69,00"],
      ["69,9", 6990, "69,90"],
      ["69,90", 6990, "69,90"],
      ["69,", 6900, "69,00"],
      ["0,01", 1, "0,01"],
      ["99,99", 9999, "99,99"],
      ["100", 10000, "100,00"],
      ["1500", 150000, "1.500,00"],
      ["1500,50", 150050, "1.500,50"],
      ["1.500,50", 150050, "1.500,50"],
      ["R$ 69,90", 6990, "69,90"],
    ];

    for (const [raw, expectedCents, expectedFormatted] of cases) {
      const parsed = parseBrlCurrencyInput(raw, { allowEmpty: false, allowZero: false });
      expect(parsed).toEqual({
        ok: true,
        cents: expectedCents,
        status: "valid",
      });
      if (parsed.ok) {
        expect(formatCentsToBrlInput(parsed.cents)).toBe(expectedFormatted);
      }
    }
  });

  it("interpreta notação decimal com ponto de 1 ou 2 casas sem multiplicar por 100", () => {
    expect(parseBrlCurrencyInput("69.9")).toEqual({ ok: true, cents: 6990, status: "valid" });
    expect(parseBrlCurrencyInput("69.90")).toEqual({ ok: true, cents: 6990, status: "valid" });
    expect(parseBrlCurrencyInput("1500.50")).toEqual({
      ok: true,
      cents: 150050,
      status: "valid",
    });
    expect(parseBrlCurrencyInput("1.500.000")).toEqual({
      ok: true,
      cents: 150000000,
      status: "valid",
    });
  });

  it("rejeita explicitamente entradas ambíguas com ponto de 3 dígitos (não multiplica silenciosamente)", () => {
    const ambiguous1500 = parseBrlCurrencyInput("1.500");
    expect(ambiguous1500.ok).toBe(false);
    if (!ambiguous1500.ok) {
      expect(ambiguous1500.code).toBe("ambiguous_dot");
    }

    // Bug histórico "6.009" jamais pode virar 600900 cents (6009,00)
    const legacyTrap = parseBrlCurrencyInput("6.009");
    expect(legacyTrap.ok).toBe(false);
    expect(ProductInvariants.parseToCents("6.009")).toBe(0);
  });

  it("rejeita mais de 2 casas decimais, textos inválidos, negativos e overflow numérico", () => {
    const threeDecComma = parseBrlCurrencyInput("69,999");
    expect(threeDecComma.ok).toBe(false);
    if (!threeDecComma.ok) expect(threeDecComma.code).toBe("too_many_decimals");

    const threeDecZeroDot = parseBrlCurrencyInput("0.123");
    expect(threeDecZeroDot.ok).toBe(false);
    if (!threeDecZeroDot.ok) expect(threeDecZeroDot.code).toBe("too_many_decimals");

    const letters = parseBrlCurrencyInput("abc");
    expect(letters.ok).toBe(false);
    if (!letters.ok) expect(letters.code).toBe("invalid_format");

    const doubleComma = parseBrlCurrencyInput("12,3,4");
    expect(doubleComma.ok).toBe(false);
    if (!doubleComma.ok) expect(doubleComma.code).toBe("invalid_format");

    const negative = parseBrlCurrencyInput("-10,00");
    expect(negative.ok).toBe(false);
    if (!negative.ok) expect(negative.code).toBe("negative");

    const overflow = parseBrlCurrencyInput("9999999999,00");
    expect(overflow.ok).toBe(false);
    if (!overflow.ok) expect(overflow.code).toBe("overflow");

    const atLimit = parseBrlCurrencyInput("21474836,47");
    expect(atLimit).toEqual({
      ok: true,
      cents: MAX_DB_INTEGER_CENTS,
      status: "valid",
    });
  });

  it("diferencia corretamente campo vazio opcional, vazio obrigatório e zero", () => {
    expect(parseBrlCurrencyInput("", { allowEmpty: true })).toEqual({
      ok: true,
      cents: null,
      status: "empty",
    });

    const reqEmpty = parseBrlCurrencyInput("", { allowEmpty: false });
    expect(reqEmpty.ok).toBe(false);
    if (!reqEmpty.ok) expect(reqEmpty.code).toBe("empty");

    expect(parseBrlCurrencyInput("0,00", { allowZero: true })).toEqual({
      ok: true,
      cents: 0,
      status: "valid",
    });

    const zeroBlocked = parseBrlCurrencyInput("0,00", { allowZero: false });
    expect(zeroBlocked.ok).toBe(false);
    if (!zeroBlocked.ok) expect(zeroBlocked.code).toBe("zero_not_allowed");
  });

  it("evita imprecisões clássicas de ponto flutuante (0.10, 0.29, 19.99, 69.90, 99.99, 1500.50)", () => {
    expect(numberReaisToCents(0.1)).toEqual({ ok: true, cents: 10, status: "valid" });
    expect(numberReaisToCents(0.29)).toEqual({ ok: true, cents: 29, status: "valid" });
    expect(numberReaisToCents(19.99)).toEqual({ ok: true, cents: 1999, status: "valid" });
    expect(numberReaisToCents(69.9)).toEqual({ ok: true, cents: 6990, status: "valid" });
    expect(numberReaisToCents(99.99)).toEqual({ ok: true, cents: 9999, status: "valid" });
    expect(numberReaisToCents(1500.5)).toEqual({ ok: true, cents: 150050, status: "valid" });
  });

  it("corrige ProductInvariants e BillingInvariants contra multiplicação por 100x", () => {
    expect(ProductInvariants.parseToCents("6.009")).toBe(0);
    expect(ProductInvariants.parseToCents("69.90")).toBe(6990);
    expect(ProductInvariants.parseToCents("1.500,50")).toBe(150050);

    expect(BillingInvariants.parseReaisToCents("149.90")).toBe(14990);
    expect(BillingInvariants.parseReaisToCents("149,90")).toBe(14990);
    expect(BillingInvariants.parseReaisToCents("2500,00")).toBe(250000);
    expect(() => BillingInvariants.parseReaisToCents("1.500")).toThrow(/ambíguo/i);
  });
});
