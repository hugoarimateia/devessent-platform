/**
 * DevEssent Platform — Service Worker (Online-First Multi-Tenant Safe)
 *
 * Regras invioláveis de segurança:
 * 1. NUNCA armazena respostas autenticadas, HTML de sessão, dados privados,
 *    APIs (/api/*, /auth/*), payloads RSC/Flight, Server Actions ou mutações.
 * 2. NUNCA executa cache em rotas privadas (/dashboard, /admin, /loja/*, /login).
 * 3. Armazena exclusivamente recursos estáticos públicos da allowlist explícita
 *    e o fallback público `/offline`.
 * 4. Atualização segura sem skipWaiting automático: aguarda confirmação explícita
 *    do usuário via mensagem `DEVESSENT_SW_SKIP_WAITING`.
 */

const SW_VERSION = "2026-11-26-v1";
const CACHE_PREFIX = "devessent-pwa-public-";
const CACHE_NAME = CACHE_PREFIX + SW_VERSION;
const OFFLINE_URL = "/offline";

const PRECACHE_URLS = [
  OFFLINE_URL,
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/maskable-192.png",
  "/icons/maskable-512.png",
  "/icons/apple-touch-icon.png",
  "/images/brand/devessent-symbol-dark.png",
  "/images/brand/devessent-symbol-dark.webp",
  "/images/brand/devessent-symbol-light.png",
  "/images/brand/devessent-symbol-light.webp",
  "/images/brand/devessent-logo-dark.webp",
  "/images/brand/devessent-logo-light.webp",
  "/images/horizon-dark-2x.webp",
  "/images/auth/login-hero-dark.webp",
  "/images/auth/login-hero-light.webp",
];

const PUBLIC_STATIC_PREFIXES = [
  "/icons/",
  "/images/brand/",
  "/images/auth/",
  "/images/horizon-",
  "/fonts/",
  "/_next/static/",
  "/assets/",
];

const FORBIDDEN_PREFIXES = [
  "/api/",
  "/auth/",
  "/dashboard",
  "/admin",
  "/loja/",
  "/convite/",
  "/login",
  "/recuperar-senha",
  "/redefinir-senha",
];

function isPublicStaticAsset(pathname) {
  return PUBLIC_STATIC_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

function isForbiddenPath(pathname) {
  if (pathname === "/") return true;
  return FORBIDDEN_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(prefix)
  );
}

function hasSensitiveNextHeaders(request) {
  const h = request.headers;
  return (
    h.has("RSC") ||
    h.has("Next-Router-State-Tree") ||
    h.has("Next-Router-Prefetch") ||
    h.has("Next-Router-Segment-Prefetch") ||
    h.has("Next-Action")
  );
}

function isCacheablePublicResponse(requestUrl, response) {
  if (!response || !response.ok || response.status !== 200) return false;
  if (response.type !== "basic") return false;
  if (response.headers.has("Set-Cookie")) return false;
  if (isForbiddenPath(requestUrl.pathname)) return false;
  if (!isPublicStaticAsset(requestUrl.pathname)) return false;

  const cc = (response.headers.get("Cache-Control") || "").toLowerCase();
  if (
    cc.includes("private") ||
    cc.includes("no-store") ||
    cc.includes("no-cache")
  ) {
    return false;
  }

  const ct = (response.headers.get("Content-Type") || "").toLowerCase();
  if (ct.includes("text/html") || ct.includes("text/x-component")) {
    return false;
  }

  return true;
}

function extractOfflineStaticAssets(html) {
  const matches =
    html.match(
      /\/(?:_next\/static|assets|fonts)\/[A-Za-z0-9\-._\/%()~]+\.(?:js|css|woff2|png|webp|svg)/g
    ) || [];
  const unique = new Set();
  for (const assetPath of matches) {
    if (isPublicStaticAsset(assetPath) && !isForbiddenPath(assetPath)) {
      unique.add(assetPath);
    }
  }
  return Array.from(unique);
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      const discoveredOfflineAssets = [];

      await Promise.allSettled(
        PRECACHE_URLS.map(async (url) => {
          try {
            const res = await fetch(new Request(url, { cache: "reload" }));
            if (res.ok && res.status === 200 && res.type === "basic") {
              if (url === OFFLINE_URL) {
                const htmlText = await res.clone().text();
                discoveredOfflineAssets.push(...extractOfflineStaticAssets(htmlText));
              }
              await cache.put(url, res);
            }
          } catch {
            // Falha isolada em um asset não impede a instalação resiliente do SW
          }
        })
      );

      if (discoveredOfflineAssets.length > 0) {
        const uniqueOfflineAssets = Array.from(new Set(discoveredOfflineAssets));
        await Promise.allSettled(
          uniqueOfflineAssets.map(async (assetPath) => {
            try {
              const existing = await cache.match(assetPath);
              if (existing) return;
              const assetRes = await fetch(new Request(assetPath, { cache: "reload" }));
              const assetUrl = new URL(assetPath, self.location.origin);
              if (isCacheablePublicResponse(assetUrl, assetRes)) {
                await cache.put(assetPath, assetRes);
              }
            } catch {
              // Preserva instalação resiliente mesmo em falha isolada de subrecurso
            }
          })
        );
      }
    })
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
          .map((obsoleteKey) => caches.delete(obsoleteKey))
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener("message", (event) => {
  const data = event.data;
  if (!data || typeof data !== "object") return;

  if (data.type === "DEVESSENT_SW_SKIP_WAITING") {
    self.skipWaiting();
    return;
  }

  if (data.type === "DEVESSENT_SW_GET_VERSION" && event.ports && event.ports[0]) {
    event.ports[0].postMessage({
      version: SW_VERSION,
      cacheName: CACHE_NAME,
    });
  }
});

self.addEventListener("fetch", (event) => {
  const { request } = event;

  if (request.method !== "GET") {
    return;
  }

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) {
    return;
  }

  if (hasSensitiveNextHeaders(request) || url.searchParams.has("_rsc")) {
    return;
  }

  if (
    url.pathname.startsWith("/api/") ||
    url.pathname.startsWith("/auth/") ||
    url.pathname.startsWith("/loja/")
  ) {
    return;
  }

  // Navegações HTML: sempre Network-Only (sem cache de páginas privadas/SSR).
  // Só serve `/offline` em falha real de conectividade de rede.
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(async () => {
        const cachedOffline = await caches.match(OFFLINE_URL);
        if (cachedOffline) {
          return cachedOffline;
        }
        return new Response(
          "<!doctype html><html lang='pt-BR'><body style='background:#0B0714;color:#F6F2FF;font-family:sans-serif;display:grid;place-items:center;min-height:100vh;margin:0;padding:24px;text-align:center'><div><h1>Você está sem conexão.</h1><p>A DevEssent Platform precisa de internet para operar com segurança.</p></div></body></html>",
          {
            status: 503,
            headers: { "Content-Type": "text/html; charset=utf-8" },
          }
        );
      })
    );
    return;
  }

  // Somente subrecursos estáticos públicos explicitamente autorizados podem ir para o Cache Storage
  if (isPublicStaticAsset(url.pathname) && !isForbiddenPath(url.pathname)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE_NAME);
        const cached = await cache.match(request);
        if (cached) {
          return cached;
        }

        const networkResponse = await fetch(request);
        if (isCacheablePublicResponse(url, networkResponse)) {
          await cache.put(request, networkResponse.clone());
        }
        return networkResponse;
      })()
    );
  }
});
