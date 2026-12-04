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

export class PayloadTooLargeError extends ValidationError {}

/**
 * Rejeita corpos HTTP acima do limite real de bytes antes do JSON.parse() (mitigacao TD-02).
 */
export function assertRawPayloadByteLimit(
  rawText: string,
  maxBytes = DEFAULT_JSON_BOUNDS.maxBytes
): void {
  const actualBytes = new TextEncoder().encode(rawText || "").byteLength;
  if (actualBytes > maxBytes) {
    throw new PayloadTooLargeError(
      `PAYLOAD_TOO_LARGE: O corpo da requisicao excede o limite de ${maxBytes} bytes.`
    );
  }
}

async function readBoundedStreamMessage(
  msg: { headers: Headers; body: ReadableStream<Uint8Array> | null; text: () => Promise<string> },
  maxBytes: number,
  label: string
): Promise<string> {
  const contentLengthHeader = msg.headers.get("content-length");
  if (contentLengthHeader !== null && contentLengthHeader.trim() !== "") {
    const declaredLength = Number(contentLengthHeader);
    if (!Number.isFinite(declaredLength) || declaredLength < 0) {
      throw new ValidationError("Cabecalho Content-Length invalido.");
    }
    if (declaredLength > maxBytes) {
      throw new PayloadTooLargeError(
        `PAYLOAD_TOO_LARGE: Content-Length (${declaredLength}) excede o limite de ${maxBytes} bytes (${label}).`
      );
    }
  }

  if (!msg.body) {
    const fallbackText = await msg.text();
    assertRawPayloadByteLimit(fallbackText, maxBytes);
    return fallbackText;
  }

  const reader = msg.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;

      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new PayloadTooLargeError(
          `PAYLOAD_TOO_LARGE: Stream HTTP (${label}) excedeu o limite real de ${maxBytes} bytes.`
        );
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const combined = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return new TextDecoder("utf-8", { fatal: false }).decode(combined);
}

/**
 * Lê o corpo HTTP de requisição em streaming interrompendo a leitura imediatamente quando o
 * acumulado ultrapassa maxBytes (§13 / TD-02).
 */
export async function readBoundedRequestBody(
  request: Request,
  maxBytes = DEFAULT_JSON_BOUNDS.maxBytes
): Promise<string> {
  return readBoundedStreamMessage(request, maxBytes, "request");
}

/**
 * Lê respostas externas de provedores com teto rígido de bytes antes de JSON.parse() (§24).
 */
export async function readBoundedResponseBody(
  response: Response,
  maxBytes = DEFAULT_JSON_BOUNDS.maxBytes
): Promise<string> {
  return readBoundedStreamMessage(response, maxBytes, "provider_response");
}

const DEFAULT_OAUTH_RETURN_PATH = "/dashboard/retail/pagamentos?tab=contas";

/**
 * Garante redirecionamento estritamente interno após callback OAuth, prevenindo open redirects (§7).
 */
export function sanitizeInternalReturnPath(
  raw: string | null | undefined,
  fallback = DEFAULT_OAUTH_RETURN_PATH
): string {
  const candidate = (raw || "").trim();
  if (!candidate || candidate.length > 240) return fallback;
  if (/[\r\n\0\\]/.test(candidate)) return fallback;
  if (!candidate.startsWith("/dashboard/retail/pagamentos") || candidate.startsWith("//")) {
    return fallback;
  }
  try {
    const parsed = new URL(candidate, "https://devessent.internal");
    if (
      parsed.origin !== "https://devessent.internal" ||
      !parsed.pathname.startsWith("/dashboard/retail/pagamentos")
    ) {
      return fallback;
    }
    return `${parsed.pathname}${parsed.search}`;
  } catch {
    return fallback;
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
