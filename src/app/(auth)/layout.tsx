import * as React from "react";
import type { Metadata } from "next";
import { AuthShell } from "@/components/auth/auth-shell";
import { DEVESSENT_PWA_METADATA } from "@/lib/pwa/pwa-metadata";

export const metadata: Metadata = {
  ...DEVESSENT_PWA_METADATA,
  title: "DevEssent Platform | Acesso",
  description: "Sua plataforma para desenvolver, operar e evoluir.",
};

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <AuthShell>{children}</AuthShell>;
}
