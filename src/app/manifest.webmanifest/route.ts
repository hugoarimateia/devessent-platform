import { NextResponse } from "next/server";
import { getDevessentManifest } from "@/lib/pwa/pwa-metadata";

/**
 * Endpoint oficial `/manifest.webmanifest` da DevEssent Platform.
 * Servido como Route Handler explícito (em vez de `src/app/manifest.ts`) para evitar
 * que o Next.js injete automaticamente `<link rel="manifest">` nas vitrines públicas `/loja/[slug]`.
 */
export const dynamic = "force-static";

export function GET() {
  return NextResponse.json(getDevessentManifest(), {
    headers: {
      "Content-Type": "application/manifest+json; charset=utf-8",
      "Cache-Control": "public, max-age=0, must-revalidate",
    },
  });
}
