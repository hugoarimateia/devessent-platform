import type { Metadata } from "next";
import { DEVESSENT_PWA_METADATA } from "@/lib/pwa/pwa-metadata";
import { OfflineView } from "@/components/pwa/offline-view";

export const metadata: Metadata = {
  ...DEVESSENT_PWA_METADATA,
  title: "Sem conexão | DevEssent Platform",
  description: "Você está sem conexão com a internet.",
  robots: { index: false, follow: false },
};

export default function OfflinePage() {
  return <OfflineView />;
}
