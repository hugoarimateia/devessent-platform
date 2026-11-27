import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { GET as getManifestRoute } from "@/app/manifest.webmanifest/route";
import {
  PWA_CACHE_NAME,
  PWA_CACHE_PREFIX,
  PWA_SW_VERSION,
  isAllowedPublicStaticPath,
  isForbiddenPrivatePath,
  isResponseCacheableByPwa,
} from "@/lib/pwa/pwa-policy";
import { DEVESSENT_PWA_METADATA, getDevessentManifest } from "@/lib/pwa/pwa-metadata";

describe("PWA Experience — Manifesto, Ícones Oficiais, Política Online-First e Service Worker", () => {
  it("gera o Web App Manifest oficial sem credenciais ou trava de orientação e serve Content-Type correto", async () => {
    const data = getDevessentManifest();
    const res = getManifestRoute();
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/manifest+json");
    const routeJson = await res.json();
    expect(routeJson).toEqual(data);
    expect(data.id).toBe("/");
    expect(data.name).toBe("DevEssent Platform");
    expect(data.short_name).toBe("DevEssent");
    expect(data.description).toBe(
      "Sua plataforma para desenvolver, operar e evoluir."
    );
    expect(data.start_url).toBe("/");
    expect(data.scope).toBe("/");
    expect(data.display).toBe("standalone");
    expect(data.background_color).toBe("#0B0714");
    expect(data.theme_color).toBe("#0B0714");
    expect(data.lang).toBe("pt-BR");
    expect(data.categories).toEqual(["business", "productivity"]);
    expect("orientation" in data).toBe(false);

    const icons = data.icons ?? [];
    expect(icons.some((i) => i.src === "/icons/icon-192.png" && i.sizes === "192x192" && i.purpose === "any")).toBe(true);
    expect(icons.some((i) => i.src === "/icons/icon-512.png" && i.sizes === "512x512" && i.purpose === "any")).toBe(true);
    expect(icons.some((i) => i.src === "/icons/maskable-192.png" && i.sizes === "192x192" && i.purpose === "maskable")).toBe(true);
    expect(icons.some((i) => i.src === "/icons/maskable-512.png" && i.sizes === "512x512" && i.purpose === "maskable")).toBe(true);

    const serialized = JSON.stringify(data).toLowerCase();
    expect(serialized).not.toContain("token");
    expect(serialized).not.toContain("secret");
    expect(serialized).not.toContain("tenant");
  });

  it("dispõe fisicamente de todos os ícones derivados oficiais e metadados Apple", () => {
    const requiredIcons = [
      "icon-48.png",
      "icon-72.png",
      "icon-96.png",
      "icon-128.png",
      "icon-144.png",
      "icon-152.png",
      "icon-167.png",
      "icon-180.png",
      "icon-192.png",
      "icon-256.png",
      "icon-384.png",
      "icon-512.png",
      "maskable-192.png",
      "maskable-512.png",
      "apple-touch-icon.png",
    ];

    for (const file of requiredIcons) {
      const fullPath = path.resolve("public/icons", file);
      expect(fs.existsSync(fullPath), `Ausente: ${file}`).toBe(true);
      const buf = fs.readFileSync(fullPath);
      // Assinatura PNG válida
      expect(buf.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
    }

    expect(DEVESSENT_PWA_METADATA.manifest).toBe("/manifest.webmanifest");
    expect(DEVESSENT_PWA_METADATA.applicationName).toBe("DevEssent Platform");
  });

  it("bloqueia qualquer cache de rotas autenticadas, APIs, RSC, Server Actions, cookies e lojas", () => {
    expect(isAllowedPublicStaticPath("/icons/icon-192.png")).toBe(true);
    expect(isAllowedPublicStaticPath("/images/brand/devessent-symbol-dark.png")).toBe(true);
    expect(isAllowedPublicStaticPath("/_next/static/chunks/app.js")).toBe(true);
    expect(isAllowedPublicStaticPath("/assets/client-chunk.js")).toBe(true);

    expect(isForbiddenPrivatePath("/dashboard")).toBe(true);
    expect(isForbiddenPrivatePath("/dashboard/retail/pedidos")).toBe(true);
    expect(isForbiddenPrivatePath("/admin/comercial")).toBe(true);
    expect(isForbiddenPrivatePath("/api/health")).toBe(true);
    expect(isForbiddenPrivatePath("/auth/callback")).toBe(true);
    expect(isForbiddenPrivatePath("/loja/atelie-demonstrativo")).toBe(true);

    // Permitido: imagem pública estática cacheável
    expect(
      isResponseCacheableByPwa({
        method: "GET",
        sameOrigin: true,
        pathname: "/icons/icon-192.png",
        status: 200,
        responseType: "basic",
        cacheControl: "public, max-age=86400",
        contentType: "image/png",
        hasSetCookie: false,
        hasRscOrActionHeader: false,
        hasRscQuery: false,
      })
    ).toBe(true);

    // Proibido: mutações, RSC, Set-Cookie, private/no-store, HTML, cross-origin
    expect(
      isResponseCacheableByPwa({
        method: "POST",
        sameOrigin: true,
        pathname: "/icons/icon-192.png",
        status: 200,
        responseType: "basic",
        cacheControl: "public, max-age=86400",
        contentType: "image/png",
        hasSetCookie: false,
        hasRscOrActionHeader: false,
        hasRscQuery: false,
      })
    ).toBe(false);

    expect(
      isResponseCacheableByPwa({
        method: "GET",
        sameOrigin: true,
        pathname: "/dashboard",
        status: 200,
        responseType: "basic",
        cacheControl: "private, no-store",
        contentType: "text/html",
        hasSetCookie: false,
        hasRscOrActionHeader: false,
        hasRscQuery: false,
      })
    ).toBe(false);

    expect(
      isResponseCacheableByPwa({
        method: "GET",
        sameOrigin: true,
        pathname: "/_next/static/chunk.js",
        status: 200,
        responseType: "basic",
        cacheControl: "public, max-age=3600",
        contentType: "application/javascript",
        hasSetCookie: true,
        hasRscOrActionHeader: false,
        hasRscQuery: false,
      })
    ).toBe(false);

    expect(
      isResponseCacheableByPwa({
        method: "GET",
        sameOrigin: true,
        pathname: "/_next/static/data.js",
        status: 200,
        responseType: "basic",
        cacheControl: "public, max-age=3600",
        contentType: "text/x-component",
        hasSetCookie: false,
        hasRscOrActionHeader: true,
        hasRscQuery: true,
      })
    ).toBe(false);
  });

  it("garante invariantes de segurança, versionamento e atualização controlada em public/sw.js", () => {
    const swPath = path.resolve("public/sw.js");
    expect(fs.existsSync(swPath)).toBe(true);
    const sw = fs.readFileSync(swPath, "utf8");

    expect(sw).toContain(`SW_VERSION = "${PWA_SW_VERSION}"`);
    expect(sw).toContain(`CACHE_PREFIX = "${PWA_CACHE_PREFIX}"`);
    expect(PWA_CACHE_NAME).toBe(`${PWA_CACHE_PREFIX}${PWA_SW_VERSION}`);
    expect(sw).toContain("DEVESSENT_SW_SKIP_WAITING");
    expect(sw).toContain('request.mode === "navigate"');
    expect(sw).toContain("caches.match(OFFLINE_URL)");
    // Nunca chama self.skipWaiting() no bloco de install automático
    const installBlock = sw.slice(
      sw.indexOf('addEventListener("install"'),
      sw.indexOf('addEventListener("activate"')
    );
    expect(installBlock).not.toContain("skipWaiting");
  });
});
