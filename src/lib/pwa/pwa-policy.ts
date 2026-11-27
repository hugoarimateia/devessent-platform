export const PWA_SW_VERSION = "2026-11-26-v1";
export const PWA_CACHE_PREFIX = "devessent-pwa-public-";
export const PWA_CACHE_NAME = `${PWA_CACHE_PREFIX}${PWA_SW_VERSION}`;
export const PWA_OFFLINE_URL = "/offline";

export const PWA_PUBLIC_STATIC_PREFIXES = [
  "/icons/",
  "/images/brand/",
  "/images/auth/",
  "/images/horizon-",
  "/fonts/",
  "/_next/static/",
  "/assets/",
] as const;

export const PWA_FORBIDDEN_PRIVATE_PREFIXES = [
  "/api/",
  "/auth/",
  "/dashboard",
  "/admin",
  "/loja/",
  "/convite/",
  "/login",
  "/recuperar-senha",
  "/redefinir-senha",
] as const;

export const PWA_NEXT_SENSITIVE_HEADERS = [
  "rsc",
  "next-router-state-tree",
  "next-router-prefetch",
  "next-router-segment-prefetch",
  "next-action",
] as const;

export function isAllowedPublicStaticPath(pathname: string): boolean {
  if (!pathname.startsWith("/")) return false;
  return PWA_PUBLIC_STATIC_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

export function isForbiddenPrivatePath(pathname: string): boolean {
  if (!pathname.startsWith("/")) return true;
  if (pathname === "/") return true;
  return PWA_FORBIDDEN_PRIVATE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(prefix)
  );
}

export interface PwaResponseCacheCheckInput {
  method: string;
  sameOrigin: boolean;
  pathname: string;
  status: number;
  responseType: string;
  cacheControl: string | null;
  contentType: string | null;
  hasSetCookie: boolean;
  hasRscOrActionHeader: boolean;
  hasRscQuery: boolean;
}

/**
 * Política estrita de segurança para cache do Service Worker.
 * Retorna `true` somente para subrecursos estáticos públicos da allowlist,
 * garantindo que dados autenticados, HTML SSR, payloads RSC, APIs ou Server Actions
 * jamais sejam persistidos em Cache Storage.
 */
export function isResponseCacheableByPwa(
  input: PwaResponseCacheCheckInput
): boolean {
  if (input.method.toUpperCase() !== "GET") return false;
  if (!input.sameOrigin) return false;
  if (input.status !== 200) return false;
  if (input.responseType && input.responseType !== "basic") return false;
  if (input.hasSetCookie) return false;
  if (input.hasRscOrActionHeader) return false;
  if (input.hasRscQuery) return false;
  if (isForbiddenPrivatePath(input.pathname)) return false;
  if (!isAllowedPublicStaticPath(input.pathname)) return false;

  const cc = (input.cacheControl || "").toLowerCase();
  if (
    cc.includes("private") ||
    cc.includes("no-store") ||
    cc.includes("no-cache")
  ) {
    return false;
  }

  const ct = (input.contentType || "").toLowerCase();
  if (ct.includes("text/html") || ct.includes("text/x-component")) {
    return false;
  }

  return true;
}
