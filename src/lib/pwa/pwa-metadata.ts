import type { Metadata, MetadataRoute } from "next";

/**
 * Web App Manifest oficial da DevEssent Platform.
 * - `id: "/"` explícito e estável conforme especificação W3C Web Install API.
 * - Sem tokens, identificadores privados de empresa/usuário ou trava de orientação.
 * - Ícones derivados exclusivamente do símbolo geométrico oficial sobre `#0B0714`.
 */
export function getDevessentManifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "DevEssent Platform",
    short_name: "DevEssent",
    description: "Sua plataforma para desenvolver, operar e evoluir.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#0B0714",
    theme_color: "#0B0714",
    lang: "pt-BR",
    dir: "ltr",
    categories: ["business", "productivity"],
    icons: [
      {
        src: "/icons/icon-144.png",
        sizes: "144x144",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-256.png",
        sizes: "256x256",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-384.png",
        sizes: "384x384",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/maskable-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "maskable",
      },
      {
        src: "/icons/maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
    shortcuts: [
      {
        name: "Visão geral",
        short_name: "Dashboard",
        description: "Acessar o painel operacional",
        url: "/dashboard",
        icons: [{ src: "/icons/icon-96.png", sizes: "96x96", type: "image/png" }],
      },
      {
        name: "Produtos",
        short_name: "Produtos",
        description: "Gerenciar catálogo comercial",
        url: "/dashboard/retail/produtos",
        icons: [{ src: "/icons/icon-96.png", sizes: "96x96", type: "image/png" }],
      },
      {
        name: "Pedidos",
        short_name: "Pedidos",
        description: "Acompanhar pedidos recebidos",
        url: "/dashboard/retail/pedidos",
        icons: [{ src: "/icons/icon-96.png", sizes: "96x96", type: "image/png" }],
      },
    ],
  };
}

/**
 * Metadados PWA oficiais da plataforma DevEssent.
 * Aplicados exclusivamente sobre rotas da plataforma (`/`, `/login`, `/dashboard/**`,
 * `/admin/**`, `/offline`) — nunca sobre vitrines públicas `/loja/[slug]`.
 */
export const DEVESSENT_PWA_METADATA: Metadata = {
  applicationName: "DevEssent Platform",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    title: "DevEssent",
    statusBarStyle: "black-translucent",
  },
  icons: {
    icon: [
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [
      { url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
    ],
  },
};
