import { ValidationError } from "@/core/errors/app-error";

export interface JsonBoundsOptions {
  maxBytes?: number;
  maxDepth?: number;
  maxKeys?: number;
  maxArrayLength?: number;
  maxStringLength?: number;
}

const DEFAULT_JSON_BOUNDS: Required<JsonBoundsOptions> = {
  maxBytes: 65_536, // 64 KB
  maxDepth: 8,
  maxKeys: 100,
  maxArrayLength: 50,
  maxStringLength: 4096,
};

/**
 * Rejeita corpos HTTP acima do limite real de bytes antes do JSON.parse() (mitigacao TD-02).
 */
export function assertRawPayloadByteLimit(
  rawText: string,
  maxBytes = DEFAULT_JSON_BOUNDS.maxBytes
): void {
  const actualBytes = new TextEncoder().encode(rawText || "").byteLength;
  if (actualBytes > maxBytes) {
    throw new ValidationError(
      `PAYLOAD_TOO_LARGE: O corpo da requisicao excede o limite de ${maxBytes} bytes.`
    );
  }
}

/**
 * Valida profundidade, contagem total de chaves, tamanho de colecoes e comprimento de strings
 * de forma iterativa antes de submeter o objeto ao parser Zod (mitigacao TD-02 / anti-DoS).
 */
export function assertJsonStructureBounds(
  value: unknown,
  options?: Omit<JsonBoundsOptions, "maxBytes">
): void {
  const maxDepth = options?.maxDepth ?? DEFAULT_JSON_BOUNDS.maxDepth;
  const maxKeys = options?.maxKeys ?? DEFAULT_JSON_BOUNDS.maxKeys;
  const maxArrayLength =
    options?.maxArrayLength ?? DEFAULT_JSON_BOUNDS.maxArrayLength;
  const maxStringLength =
    options?.maxStringLength ?? DEFAULT_JSON_BOUNDS.maxStringLength;

  let totalKeysVisited = 0;
  const stack: Array<{ node: unknown; depth: number }> = [{ node: value, depth: 0 }];

  while (stack.length > 0) {
    const current = stack.pop()!;
    const { node, depth } = current;

    if (depth > maxDepth) {
      throw new ValidationError(
        `PAYLOAD_TOO_DEEP: Profundidade de objeto excede o limite permitido (${maxDepth}).`
      );
    }

    if (typeof node === "string") {
      if (node.length > maxStringLength) {
        throw new ValidationError(
          `PAYLOAD_STRING_TOO_LONG: Campo textual excede ${maxStringLength} caracteres.`
        );
      }
      continue;
    }

    if (node === null || typeof node !== "object") {
      continue;
    }

    if (Array.isArray(node)) {
      if (node.length > maxArrayLength) {
        throw new ValidationError(
          `PAYLOAD_COLLECTION_TOO_LARGE: Lista excede o limite de ${maxArrayLength} itens.`
        );
      }
      for (let i = 0; i < node.length; i++) {
        stack.push({ node: node[i], depth: depth + 1 });
      }
      continue;
    }

    const keys = Object.keys(node as Record<string, unknown>);
    totalKeysVisited += keys.length;
    if (totalKeysVisited > maxKeys) {
      throw new ValidationError(
        `PAYLOAD_TOO_MANY_KEYS: Payload excede o limite de ${maxKeys} chaves.`
      );
    }

    const record = node as Record<string, unknown>;
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if (k.length > 128) {
        throw new ValidationError(
          "PAYLOAD_KEY_TOO_LONG: Nome de propriedade excede o limite permitido."
        );
      }
      stack.push({ node: record[k], depth: depth + 1 });
    }
  }
}

/**
 * Executa parsing seguro de JSON com checagem previa de bytes e limites estruturais antes do Zod.
 */
export function parseBoundedJson(
  rawBody: string,
  options?: JsonBoundsOptions
): unknown {
  const maxBytes = options?.maxBytes ?? DEFAULT_JSON_BOUNDS.maxBytes;
  assertRawPayloadByteLimit(rawBody, maxBytes);

  let parsed: unknown;
  try {
    parsed = rawBody ? JSON.parse(rawBody) : {};
  } catch {
    throw new ValidationError("Payload JSON invalido ou malformado.");
  }

  assertJsonStructureBounds(parsed, options);
  return parsed;
}
