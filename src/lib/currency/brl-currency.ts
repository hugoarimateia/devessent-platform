export const MAX_DB_INTEGER_CENTS = 2_147_483_647;

export type ParseBrlErrorCode =
  | "empty"
  | "negative"
  | "invalid_format"
  | "too_many_decimals"
  | "ambiguous_dot"
  | "zero_not_allowed"
  | "overflow";

export type ParseBrlCurrencyResult =
  | {
      ok: true;
      cents: number | null;
      status: "empty" | "valid";
    }
  | {
      ok: false;
      code: ParseBrlErrorCode;
      message: string;
    };

export interface ParseBrlCurrencyOptions {
  allowEmpty?: boolean;
  allowZero?: boolean;
  maxCents?: number;
}

const STRICT_THOUSANDS_GROUP_RE = /^\d{1,3}(\.\d{3})+$/;
const STRICT_MULTI_THOUSANDS_RE = /^\d{1,3}(\.\d{3}){2,}$/;
const PLAIN_DIGITS_RE = /^\d+$/;

/**
 * Formata centavos inteiros para exibição pt-BR em campos monetários (ex.: 6990 -> "69,90", 150050 -> "1.500,50").
 * Retorna string vazia quando `cents` é null ou undefined.
 */
export function formatCentsToBrlInput(cents: number | null | undefined): string {
  if (cents === null || cents === undefined || !Number.isFinite(cents)) {
    return "";
  }
  const safe = Math.trunc(cents);
  const isNegative = safe < 0;
  const abs = Math.abs(safe);
  const intPart = Math.floor(abs / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  const decPart = String(abs % 100).padStart(2, "0");
  return `${isNegative ? "-" : ""}${intPart},${decPart}`;
}

/**
 * Interpreta entrada monetária em Real (BRL) usando exclusivamente aritmética de string e BigInt em centavos inteiros.
 * Evita multiplicações imprecisas em ponto flutuante e rejeita entradas ambíguas com separador `.` de 3 dígitos (ex.: "1.500").
 */
export function parseBrlCurrencyInput(
  raw: string,
  options: ParseBrlCurrencyOptions = {}
): ParseBrlCurrencyResult {
  const {
    allowEmpty = true,
    allowZero = true,
    maxCents = MAX_DB_INTEGER_CENTS,
  } = options;

  let cleaned = (raw ?? "").replace(/\u00a0/g, " ").trim();
  if (/^R\$/i.test(cleaned)) {
    cleaned = cleaned.replace(/^R\$\s*/i, "").trim();
  }

  if (cleaned === "") {
    if (allowEmpty) {
      return { ok: true, cents: null, status: "empty" };
    }
    return {
      ok: false,
      code: "empty",
      message: "Informe um valor monetário.",
    };
  }

  if (cleaned.startsWith("-")) {
    return {
      ok: false,
      code: "negative",
      message: "O valor monetário não pode ser negativo.",
    };
  }

  // Remove espaços internos apenas após prefixos, rejeitando caracteres não numéricos
  cleaned = cleaned.replace(/\s+/g, "");
  if (!/^[0-9.,]+$/.test(cleaned)) {
    return {
      ok: false,
      code: "invalid_format",
      message: "Use apenas números e vírgula para centavos (ex.: 69,90).",
    };
  }

  const commaParts = cleaned.split(",");
  if (commaParts.length > 2) {
    return {
      ok: false,
      code: "invalid_format",
      message: "Formato monetário inválido: utilize apenas uma vírgula.",
    };
  }

  let intDigits = "";
  let decDigits = "00";

  if (commaParts.length === 2) {
    const [intRaw, decRaw] = commaParts;

    if (decRaw.includes(".")) {
      return {
        ok: false,
        code: "invalid_format",
        message: "Não utilize ponto na parte decimal após a vírgula.",
      };
    }

    if (decRaw.length > 2) {
      return {
        ok: false,
        code: "too_many_decimals",
        message: "Informe no máximo 2 casas decimais.",
      };
    }

    if (intRaw === "") {
      if (decRaw.length === 0) {
        return {
          ok: false,
          code: "invalid_format",
          message: "Informe um valor numérico válido.",
        };
      }
      intDigits = "0";
    } else if (intRaw.includes(".")) {
      if (!STRICT_THOUSANDS_GROUP_RE.test(intRaw)) {
        return {
          ok: false,
          code: "invalid_format",
          message: "Separador de milhares inválido antes da vírgula.",
        };
      }
      intDigits = intRaw.replace(/\./g, "");
    } else if (PLAIN_DIGITS_RE.test(intRaw)) {
      intDigits = intRaw;
    } else {
      return {
        ok: false,
        code: "invalid_format",
        message: "Parte inteira inválida.",
      };
    }

    decDigits = decRaw.padEnd(2, "0");
  } else if (cleaned.includes(".")) {
    const dotParts = cleaned.split(".");
    if (dotParts.some((p) => p === "" || !PLAIN_DIGITS_RE.test(p))) {
      return {
        ok: false,
        code: "invalid_format",
        message: "Formato numérico com ponto inválido.",
      };
    }

    if (dotParts.length > 2) {
      if (!STRICT_MULTI_THOUSANDS_RE.test(cleaned)) {
        return {
          ok: false,
          code: "invalid_format",
          message: "Formato numérico com múltiplos pontos inválido.",
        };
      }
      intDigits = dotParts.join("");
      decDigits = "00";
    } else {
      const [a, b] = dotParts;
      if (b.length === 1 || b.length === 2) {
        intDigits = a;
        decDigits = b.padEnd(2, "0");
      } else if (b.length === 3) {
        if (a === "0") {
          return {
            ok: false,
            code: "too_many_decimals",
            message: "Informe no máximo 2 casas decimais.",
          };
        }
        return {
          ok: false,
          code: "ambiguous_dot",
          message:
            "Valor ambíguo com ponto. Use vírgula para centavos (ex.: 1,50) ou digite sem ponto para reais inteiros (ex.: 1500).",
        };
      } else {
        return {
          ok: false,
          code: "too_many_decimals",
          message: "Informe no máximo 2 casas decimais.",
        };
      }
    }
  } else {
    intDigits = cleaned;
    decDigits = "00";
  }

  const normalizedInt = intDigits.replace(/^0+/, "") || "0";
  const centsBig = BigInt(normalizedInt) * 100n + BigInt(decDigits);
  const maxBig = BigInt(maxCents);

  if (centsBig > maxBig) {
    return {
      ok: false,
      code: "overflow",
      message: `Valor máximo permitido é R$ ${formatCentsToBrlInput(maxCents)}.`,
    };
  }

  if (!allowZero && centsBig === 0n) {
    return {
      ok: false,
      code: "zero_not_allowed",
      message: "Informe um valor monetário maior que zero.",
    };
  }

  return {
    ok: true,
    cents: Number(centsBig),
    status: "valid",
  };
}

/**
 * Converte um valor numérico em reais para centavos inteiros com segurança (ex.: 69.9 -> 6990).
 */
export function numberReaisToCents(
  value: number,
  options: Omit<ParseBrlCurrencyOptions, "allowEmpty"> = {}
): ParseBrlCurrencyResult {
  const { allowZero = true, maxCents = MAX_DB_INTEGER_CENTS } = options;

  if (typeof value !== "number" || !Number.isFinite(value)) {
    return {
      ok: false,
      code: "invalid_format",
      message: "Informe um valor monetário válido.",
    };
  }
  if (value < 0) {
    return {
      ok: false,
      code: "negative",
      message: "O valor monetário não pode ser negativo.",
    };
  }
  if (value * 100 > maxCents + 1) {
    return {
      ok: false,
      code: "overflow",
      message: `Valor máximo permitido é R$ ${formatCentsToBrlInput(maxCents)}.`,
    };
  }

  return parseBrlCurrencyInput(value.toFixed(2), {
    allowEmpty: false,
    allowZero,
    maxCents,
  });
}
