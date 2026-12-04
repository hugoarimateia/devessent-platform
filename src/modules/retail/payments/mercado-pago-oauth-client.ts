import {
  ForbiddenError,
  ServiceUnavailableError,
  ValidationError,
} from "@/core/errors/app-error";
import { PaymentInvariants } from "../domain/payment-invariants";
import {
  MP_OAUTH_AUTHORIZE_URL,
  MP_OAUTH_TOKEN_URL,
  MP_USERS_ME_URL,
} from "./mercado-pago-oauth-config";
import { parseBoundedJson, readBoundedResponseBody } from "./payment-payload-guard";

const MP_OAUTH_HTTP_TIMEOUT_MS = 10_000;
const MP_MAX_RESPONSE_BYTES = 64 * 1024;
const ALLOWED_KNOWN_MP_SCOPES = new Set(["read", "write", "offline_access"]);

export interface MercadoPagoOAuthTokenResponse {
  accessToken: string;
  refreshToken: string | null;
  expiresInSeconds: number;
  tokenExpiresAtIso: string;
  sellerUserId: string;
  publicKey: string | null;
  scopes: string[];
  liveMode: boolean;
}

export type MercadoPagoTokenRefreshOutcome =
  | {
      outcome: "succeeded";
      tokens: MercadoPagoOAuthTokenResponse;
      errorCode: null;
    }
  | {
      outcome: "revoked";
      errorCode: string;
      message: string;
    }
  | {
      outcome: "inconclusive";
      errorCode: string;
      message: string;
    }
  | {
      outcome: "transient_pre_send";
      errorCode: string;
      message: string;
    };

export interface VerifiedMercadoPagoSeller {
  sellerAccountId: string;
  sellerAccountLabel: string;
  siteId: string;
  isTestUser: boolean;
}

function normalizeGrantedScopes(rawScope: unknown): string[] {
  if (typeof rawScope !== "string" || !rawScope.trim()) {
    return ["read", "write", "offline_access"];
  }
  const tokens = rawScope
    .trim()
    .split(/\s+/)
    .map((s) => s.trim().toLowerCase())
    .filter((s) => /^[a-z0-9:_-]{2,48}$/.test(s));

  const unique = Array.from(new Set(tokens));
  const known = unique.filter((s) => ALLOWED_KNOWN_MP_SCOPES.has(s));
  return known.length > 0 ? unique.slice(0, 12) : ["read", "write"];
}

function parseTokenPayload(
  rawText: string,
  expectedEnvironment: "sandbox",
  contextLabel: string
): MercadoPagoOAuthTokenResponse {
  const parsed = parseBoundedJson(rawText, {
    maxBytes: MP_MAX_RESPONSE_BYTES,
    maxDepth: 5,
    maxKeys: 40,
    maxArrayLength: 20,
    maxStringLength: 2048,
  }) as Record<string, unknown>;

  if (parsed.live_mode === true) {
    throw new ForbiddenError(
      `SANDBOX_LIVE_TOKEN_BLOCKED: Provedor retornou credencial live_mode=true em ${contextLabel} no ambiente Sandbox.`
    );
  }

  const accessToken =
    typeof parsed.access_token === "string" ? parsed.access_token.trim() : "";
  if (accessToken.length < 12 || accessToken.length > 1024) {
    throw new ValidationError(
      `OAUTH_TOKEN_MISSING: Resposta de ${contextLabel} não contém access_token válido.`
    );
  }

  PaymentInvariants.assertSandboxOnlyMode(expectedEnvironment, accessToken);

  const refreshTokenRaw =
    typeof parsed.refresh_token === "string" ? parsed.refresh_token.trim() : "";
  if (refreshTokenRaw) {
    PaymentInvariants.assertSandboxOnlyMode(expectedEnvironment, refreshTokenRaw);
  }

  const userIdRaw = parsed.user_id !== undefined && parsed.user_id !== null
    ? String(parsed.user_id).trim()
    : "";
  if (!/^\d{3,32}$/.test(userIdRaw)) {
    throw new ValidationError(
      `OAUTH_USER_ID_INVALID: Resposta de ${contextLabel} não identificou um user_id numérico válido.`
    );
  }

  const expiresInNum = Number(parsed.expires_in);
  const safeExpiresIn =
    Number.isFinite(expiresInNum) && expiresInNum >= 60 && expiresInNum <= 31_536_000
      ? Math.floor(expiresInNum)
      : 15_552_000; // padrão documentado MP: 180 dias

  const publicKey =
    typeof parsed.public_key === "string" && parsed.public_key.trim().length > 0
      ? parsed.public_key.trim().slice(0, 255)
      : null;

  return {
    accessToken,
    refreshToken: refreshTokenRaw || null,
    expiresInSeconds: safeExpiresIn,
    tokenExpiresAtIso: new Date(Date.now() + safeExpiresIn * 1000).toISOString(),
    sellerUserId: userIdRaw,
    publicKey,
    scopes: normalizeGrantedScopes(parsed.scope),
    liveMode: false,
  };
}

function buildSafeSellerLabel(raw: Record<string, unknown>, id: string): string {
  const candidates = [raw.nickname, raw.first_name, raw.site_id];
  const nick =
    typeof candidates[0] === "string" ? candidates[0].trim().slice(0, 80) : "";
  const first =
    typeof candidates[1] === "string" ? candidates[1].trim().slice(0, 60) : "";
  if (nick && first && !nick.toLowerCase().includes("@")) {
    return `${nick} (${first})`.slice(0, 120);
  }
  if (nick && !nick.includes("@")) {
    return `Mercado Pago · ${nick}`.slice(0, 120);
  }
  return `Conta Mercado Pago #${id}`;
}

/**
 * Constrói a URL oficial de autorização OAuth 2.0 + PKCE S256 do Mercado Pago Brasil.
 */
export function buildMercadoPagoAuthorizeUrl(params: {
  clientId: string;
  redirectUri: string;
  state: string;
  codeChallenge: string;
}): string {
  const authUrl = new URL(MP_OAUTH_AUTHORIZE_URL);
  authUrl.searchParams.set("client_id", params.clientId);
  authUrl.searchParams.set("response_type", "code");
  authUrl.searchParams.set("platform_id", "mp");
  authUrl.searchParams.set("state", params.state);
  authUrl.searchParams.set("redirect_uri", params.redirectUri);
  authUrl.searchParams.set("code_challenge", params.codeChallenge);
  authUrl.searchParams.set("code_challenge_method", "S256");

  if (authUrl.origin !== "https://auth.mercadopago.com.br") {
    throw new ForbiddenError("OAUTH_ORIGIN_BLOCKED: Destino de autorização não oficial.");
  }

  return authUrl.toString();
}

/**
 * Troca o authorization_code pelo par access_token + refresh_token exclusivamente no servidor.
 */
export async function exchangeMercadoPagoAuthorizationCode(params: {
  clientId: string;
  clientSecret: string;
  code: string;
  redirectUri: string;
  codeVerifier: string;
  environment: "sandbox";
}): Promise<MercadoPagoOAuthTokenResponse> {
  const form = new URLSearchParams();
  form.set("grant_type", "authorization_code");
  form.set("client_id", params.clientId);
  form.set("client_secret", params.clientSecret);
  form.set("code", params.code);
  form.set("redirect_uri", params.redirectUri);
  form.set("code_verifier", params.codeVerifier);
  if (params.environment === "sandbox") {
    form.set("test_token", "true");
  }

  let res: Response;
  try {
    res = await fetch(MP_OAUTH_TOKEN_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
      },
      body: form.toString(),
      signal: AbortSignal.timeout(MP_OAUTH_HTTP_TIMEOUT_MS),
    });
  } catch {
    throw new ServiceUnavailableError(
      "OAUTH_TOKEN_EXCHANGE_TIMEOUT: Não foi possível confirmar a troca do código com o Mercado Pago."
    );
  }

  const rawBody = await readBoundedResponseBody(res, MP_MAX_RESPONSE_BYTES);

  if (!res.ok) {
    let providerErr = `HTTP_${res.status}`;
    try {
      const errObj = parseBoundedJson(rawBody, {
        maxBytes: MP_MAX_RESPONSE_BYTES,
        maxDepth: 4,
        maxKeys: 20,
        maxStringLength: 512,
      }) as Record<string, unknown>;
      if (typeof errObj.error === "string" && errObj.error.trim()) {
        providerErr = errObj.error.trim().slice(0, 64);
      }
    } catch {
      // mantém código HTTP genérico sem vazar corpo
    }

    if (res.status >= 400 && res.status < 500) {
      throw new ValidationError(
        `OAUTH_CODE_EXCHANGE_REJECTED: Autorização OAuth recusada pelo Mercado Pago (${providerErr}).`
      );
    }

    throw new ServiceUnavailableError(
      `OAUTH_TOKEN_EXCHANGE_UNAVAILABLE: Mercado Pago retornou HTTP ${res.status} na troca de token.`
    );
  }

  return parseTokenPayload(rawBody, params.environment, "oauth_exchange");
}

/**
 * Executa renovação via refresh_token com rotação e classificação explícita de falhas inconclusivas.
 */
export async function refreshMercadoPagoOAuthToken(params: {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
  environment: "sandbox";
}): Promise<MercadoPagoTokenRefreshOutcome> {
  const form = new URLSearchParams();
  form.set("grant_type", "refresh_token");
  form.set("client_id", params.clientId);
  form.set("client_secret", params.clientSecret);
  form.set("refresh_token", params.refreshToken);
  if (params.environment === "sandbox") {
    form.set("test_token", "true");
  }

  let res: Response;
  try {
    res = await fetch(MP_OAUTH_TOKEN_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
      },
      body: form.toString(),
      signal: AbortSignal.timeout(MP_OAUTH_HTTP_TIMEOUT_MS),
    });
  } catch {
    return {
      outcome: "inconclusive",
      errorCode: "REFRESH_TIMEOUT_OR_NETWORK",
      message:
        "A renovação do token excedeu o tempo limite ou perdeu conectividade. Reconexão manual necessária para evitar dessincronização do refresh token.",
    };
  }

  if (res.status === 429) {
    return {
      outcome: "transient_pre_send",
      errorCode: "REFRESH_RATE_LIMITED_429",
      message: "Limite temporário do provedor ao renovar credencial. Tente novamente em instantes.",
    };
  }

  let rawBody = "";
  try {
    rawBody = await readBoundedResponseBody(res, MP_MAX_RESPONSE_BYTES);
  } catch {
    return {
      outcome: "inconclusive",
      errorCode: "REFRESH_RESPONSE_BOUND_EXCEEDED",
      message:
        "Resposta de renovação excedeu o limite seguro. Reconecte a conta para restaurar credenciais íntegras.",
    };
  }

  if (!res.ok) {
    let mpErr = `HTTP_${res.status}`;
    try {
      const errObj = parseBoundedJson(rawBody, {
        maxBytes: MP_MAX_RESPONSE_BYTES,
        maxDepth: 4,
        maxKeys: 20,
        maxStringLength: 512,
      }) as Record<string, unknown>;
      if (typeof errObj.error === "string" && errObj.error.trim()) {
        mpErr = errObj.error.trim().slice(0, 64);
      }
    } catch {
      // ignora parser secundário
    }

    if (res.status >= 500) {
      return {
        outcome: "inconclusive",
        errorCode: `REFRESH_PROVIDER_5XX_${res.status}`,
        message:
          "Erro interno no provedor durante a rotação de token; estado da rotação é incerto e exige nova autorização.",
      };
    }

    if (res.status === 400 || res.status === 401 || res.status === 403) {
      return {
        outcome: "revoked",
        errorCode: mpErr,
        message:
          "A autorização anterior expirou ou foi revogada no Mercado Pago. Conecte novamente sua conta.",
      };
    }

    return {
      outcome: "inconclusive",
      errorCode: mpErr,
      message: "Não foi possível confirmar o novo estado da credencial no provedor.",
    };
  }

  try {
    const tokens = parseTokenPayload(rawBody, params.environment, "oauth_refresh");
    return {
      outcome: "succeeded",
      tokens,
      errorCode: null,
    };
  } catch (err) {
    return {
      outcome: "inconclusive",
      errorCode: err instanceof ForbiddenError ? "SANDBOX_LIVE_TOKEN_BLOCKED" : "REFRESH_PAYLOAD_INVALID",
      message:
        err instanceof Error
          ? err.message
          : "Resposta malformada do provedor após solicitação de renovação.",
    };
  }
}

/**
 * Confirma de forma autoritativa a identidade comercial do vendedor e garante elegibilidade Sandbox MLB.
 * Nunca utiliza e-mail como identificador financeiro imutável.
 */
export async function fetchAndVerifyMercadoPagoSellerIdentity(params: {
  accessToken: string;
  expectedUserId?: string | null;
  environment: "sandbox";
}): Promise<VerifiedMercadoPagoSeller> {
  PaymentInvariants.assertSandboxOnlyMode(params.environment, params.accessToken);

  let res: Response;
  try {
    res = await fetch(MP_USERS_ME_URL, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${params.accessToken}`,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(MP_OAUTH_HTTP_TIMEOUT_MS),
    });
  } catch {
    throw new ServiceUnavailableError(
      "MP_USERS_ME_UNAVAILABLE: Não foi possível consultar a titularidade da conta no Mercado Pago."
    );
  }

  const rawBody = await readBoundedResponseBody(res, MP_MAX_RESPONSE_BYTES);
  if (!res.ok) {
    if (res.status === 401 || res.status === 403) {
      throw new ForbiddenError(
        `OAUTH_IDENTITY_UNAUTHORIZED: Token recusado pelo Mercado Pago ao consultar titularidade (HTTP ${res.status}).`
      );
    }
    throw new ServiceUnavailableError(
      `MP_USERS_ME_ERROR: Mercado Pago retornou HTTP ${res.status} ao validar conta comercial.`
    );
  }

  const userMe = parseBoundedJson(rawBody, {
    maxBytes: MP_MAX_RESPONSE_BYTES,
    maxDepth: 6,
    maxKeys: 80,
    maxArrayLength: 40,
    maxStringLength: 1024,
  }) as Record<string, unknown>;

  const remoteId =
    userMe.id !== undefined && userMe.id !== null ? String(userMe.id).trim() : "";
  if (!/^\d{3,32}$/.test(remoteId)) {
    throw new ValidationError(
      "SELLER_IDENTITY_INVALID: /users/me não retornou identificador numérico de vendedor."
    );
  }

  if (params.expectedUserId && remoteId !== String(params.expectedUserId).trim()) {
    throw new ForbiddenError(
      "SELLER_ACCOUNT_MISMATCH: O titular autenticado em /users/me diverge do user_id retornado pelo OAuth."
    );
  }

  const siteId = typeof userMe.site_id === "string" ? userMe.site_id.trim().toUpperCase() : "";
  const tags = Array.isArray(userMe.tags) ? userMe.tags.map((t) => String(t)) : [];
  const isTestUser = tags.includes("test_user");

  if (!isTestUser || siteId !== "MLB") {
    throw new ForbiddenError(
      "SANDBOX_REAL_ACCOUNT_BLOCKED: A conta autorizada no Mercado Pago não é um Usuário de Teste MLB de Sandbox. Contas reais são bloqueadas em Staging."
    );
  }

  return {
    sellerAccountId: remoteId,
    sellerAccountLabel: buildSafeSellerLabel(userMe, remoteId),
    siteId,
    isTestUser: true,
  };
}
