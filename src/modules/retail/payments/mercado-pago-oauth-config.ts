import { ForbiddenError, ValidationError } from "@/core/errors/app-error";
import type { MercadoPagoOAuthPublicStatus } from "../types/retail.types";

export const MP_OAUTH_AUTHORIZE_URL = "https://auth.mercadopago.com.br/authorization";
export const MP_OAUTH_TOKEN_URL = "https://api.mercadopago.com/oauth/token";
export const MP_USERS_ME_URL = "https://api.mercadopago.com/users/me";
export const MP_OAUTH_CALLBACK_PATH = "/api/retail/payments/mercado-pago/oauth/callback";
export const MP_OAUTH_STATE_TTL_SECONDS = 600;
export const MP_TOKEN_REFRESH_SAFETY_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

export interface MercadoPagoOAuthConfig {
  enabled: true;
  environment: "sandbox";
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  webhookSecret: string | null;
}

function assertServerOnlyOAuthConfig(): void {
  if (typeof window !== "undefined") {
    throw new Error(
      "VIOLAÇÃO DE SEGURANÇA: Configuração OAuth do Mercado Pago é exclusiva do servidor."
    );
  }
}

function assertSecretDomainIsolation(secretValue: string, varName: string): void {
  const forbiddenSharedVars = [
    "BILLING_MP_ACCESS_TOKEN",
    "BILLING_MP_WEBHOOK_SECRET",
    "BILLING_WEBHOOK_SANDBOX_SECRET",
    "SUPABASE_SERVICE_ROLE_KEY",
    "PAYMENT_CREDENTIALS_ENCRYPTION_KEY",
    "AUTH_BRIDGE_SECRET",
  ] as const;

  for (const otherVar of forbiddenSharedVars) {
    const otherVal = process.env[otherVar]?.trim();
    if (otherVal && secretValue === otherVal) {
      throw new ForbiddenError(
        `ISOLAMENTO_FINANCEIRO: ${varName} não pode reutilizar o segredo de ${otherVar} nem misturar domínios Billing/Auth/Retail.`
      );
    }
  }
}

function resolveDefaultRedirectUri(): string {
  const explicit = process.env.MERCADO_PAGO_OAUTH_REDIRECT_URI?.trim();
  if (explicit) return explicit;
  const appBase = (process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000")
    .trim()
    .replace(/\/$/, "");
  return `${appBase}${MP_OAUTH_CALLBACK_PATH}`;
}

function validateRedirectUriShape(rawUri: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUri);
  } catch {
    throw new ValidationError(
      "OAUTH_CONFIG_INVALID: MERCADO_PAGO_OAUTH_REDIRECT_URI possui formato de URL inválido."
    );
  }

  const isLocalHost =
    parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
  const allowHttp =
    isLocalHost &&
    (process.env.NODE_ENV === "development" || process.env.NODE_ENV === "test");

  if (parsed.protocol !== "https:" && !allowHttp) {
    throw new ValidationError(
      "OAUTH_CONFIG_INVALID: MERCADO_PAGO_OAUTH_REDIRECT_URI exige HTTPS fora do ambiente local."
    );
  }

  if (parsed.pathname !== MP_OAUTH_CALLBACK_PATH || parsed.search || parsed.hash) {
    throw new ValidationError(
      `OAUTH_CONFIG_INVALID: Redirect URI deve apontar exatamente para ${MP_OAUTH_CALLBACK_PATH} sem query string ou fragmento.`
    );
  }

  return parsed.toString();
}

/**
 * Resumo público não sensível para renderizar o estado da integração OAuth na UI (ZERO segredos).
 */
export function getMercadoPagoOAuthPublicStatus(): MercadoPagoOAuthPublicStatus {
  assertServerOnlyOAuthConfig();

  const enabled =
    process.env.MERCADO_PAGO_OAUTH_ENABLED?.trim().toLowerCase() === "true";
  const clientId = process.env.MERCADO_PAGO_OAUTH_CLIENT_ID?.trim() || "";
  const clientSecret = process.env.MERCADO_PAGO_OAUTH_CLIENT_SECRET?.trim() || "";
  const webhookSecret = process.env.MERCADO_PAGO_OAUTH_WEBHOOK_SECRET?.trim() || "";
  const redirectUri = resolveDefaultRedirectUri();

  const missingKeys: string[] = [];
  if (!enabled) missingKeys.push("MERCADO_PAGO_OAUTH_ENABLED=true");
  if (!/^\d{6,32}$/.test(clientId)) missingKeys.push("MERCADO_PAGO_OAUTH_CLIENT_ID");
  if (clientSecret.length < 16) missingKeys.push("MERCADO_PAGO_OAUTH_CLIENT_SECRET");
  if (!process.env.MERCADO_PAGO_OAUTH_REDIRECT_URI?.trim()) {
    missingKeys.push("MERCADO_PAGO_OAUTH_REDIRECT_URI");
  }
  if (webhookSecret.length < 16) {
    missingKeys.push("MERCADO_PAGO_OAUTH_WEBHOOK_SECRET");
  }
  const sandboxModeRaw =
    process.env.MERCADO_PAGO_OAUTH_SANDBOX_MODE?.trim().toLowerCase() || "";
  const sandboxModeValid = !sandboxModeRaw || sandboxModeRaw === "true";
  if (!sandboxModeValid) {
    missingKeys.push("MERCADO_PAGO_OAUTH_SANDBOX_MODE=true");
  }

  let redirectValid = false;
  try {
    validateRedirectUriShape(redirectUri);
    redirectValid = true;
  } catch {
    redirectValid = false;
    if (!missingKeys.includes("MERCADO_PAGO_OAUTH_REDIRECT_URI")) {
      missingKeys.push("MERCADO_PAGO_OAUTH_REDIRECT_URI");
    }
  }

  const configured =
    enabled &&
    sandboxModeValid &&
    /^\d{6,32}$/.test(clientId) &&
    clientSecret.length >= 16 &&
    redirectValid;

  return {
    enabled,
    configured,
    environment: "sandbox",
    redirectUri,
    hasWebhookSecret: webhookSecret.length >= 16,
    missingKeys,
  };
}

/**
 * Resolve e valida configuração OAuth dedicada ao Mercado Pago no domínio Retail (Fail-Closed).
 */
export function resolveMercadoPagoOAuthConfig(): MercadoPagoOAuthConfig {
  assertServerOnlyOAuthConfig();

  const enabled =
    process.env.MERCADO_PAGO_OAUTH_ENABLED?.trim().toLowerCase() === "true";
  if (!enabled) {
    throw new ValidationError(
      "OAUTH_DISABLED: A conexão automática via Mercado Pago está desativada neste ambiente enquanto aguarda credenciais oficiais do aplicativo."
    );
  }

  const oauthEnv = (
    process.env.MERCADO_PAGO_OAUTH_ENVIRONMENT?.trim() || "sandbox"
  ).toLowerCase();
  if (oauthEnv !== "sandbox") {
    throw new ForbiddenError(
      "FAIL-CLOSED: Apenas MERCADO_PAGO_OAUTH_ENVIRONMENT=sandbox é permitido nesta fase."
    );
  }

  const sandboxModeRaw = process.env.MERCADO_PAGO_OAUTH_SANDBOX_MODE?.trim().toLowerCase();
  if (sandboxModeRaw && sandboxModeRaw !== "true") {
    throw new ForbiddenError(
      "FAIL-CLOSED: MERCADO_PAGO_OAUTH_SANDBOX_MODE deve ser 'true' enquanto em Sandbox."
    );
  }

  const clientId = process.env.MERCADO_PAGO_OAUTH_CLIENT_ID?.trim() || "";
  if (!/^\d{6,32}$/.test(clientId)) {
    throw new ValidationError(
      "OAUTH_NOT_CONFIGURED: MERCADO_PAGO_OAUTH_CLIENT_ID ausente ou inválido."
    );
  }

  const billingAppId = process.env.BILLING_MP_APPLICATION_ID?.trim();
  if (billingAppId && billingAppId === clientId) {
    throw new ForbiddenError(
      "ISOLAMENTO_FINANCEIRO: MERCADO_PAGO_OAUTH_CLIENT_ID não pode compartilhar o mesmo APP_ID de BILLING_MP_APPLICATION_ID."
    );
  }

  const clientSecret = process.env.MERCADO_PAGO_OAUTH_CLIENT_SECRET?.trim() || "";
  if (clientSecret.length < 16) {
    throw new ValidationError(
      "OAUTH_NOT_CONFIGURED: MERCADO_PAGO_OAUTH_CLIENT_SECRET ausente ou inválido."
    );
  }
  assertSecretDomainIsolation(clientSecret, "MERCADO_PAGO_OAUTH_CLIENT_SECRET");

  const redirectUri = validateRedirectUriShape(resolveDefaultRedirectUri());
  const webhookSecret = resolveMercadoPagoAppWebhookSecret();

  return {
    enabled: true,
    environment: "sandbox",
    clientId,
    clientSecret,
    redirectUri,
    webhookSecret,
  };
}

/**
 * Resolve exclusivamente o segredo global de webhooks do aplicativo OAuth Retail do Mercado Pago.
 * Nunca faz fallback para BILLING_MP_WEBHOOK_SECRET ou credenciais de vendedores.
 */
export function resolveMercadoPagoAppWebhookSecret(): string | null {
  assertServerOnlyOAuthConfig();
  const raw = process.env.MERCADO_PAGO_OAUTH_WEBHOOK_SECRET?.trim() || "";
  if (!raw) return null;
  if (raw.length < 16) {
    throw new ValidationError(
      "OAUTH_WEBHOOK_SECRET_INVALID: MERCADO_PAGO_OAUTH_WEBHOOK_SECRET deve ter pelo menos 16 caracteres."
    );
  }
  assertSecretDomainIsolation(raw, "MERCADO_PAGO_OAUTH_WEBHOOK_SECRET");
  return raw;
}
