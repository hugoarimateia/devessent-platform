import type { Metadata } from "next";
import { AuthShell } from "@/components/auth/auth-shell";
import { LoginEntryView } from "@/components/auth/login-entry-view";
import { sanitizeRedirectUrl } from "@/core/auth/validations/auth.schema";
import { DEVESSENT_PWA_METADATA } from "@/lib/pwa/pwa-metadata";

export const metadata: Metadata = {
  ...DEVESSENT_PWA_METADATA,
  title: "DevEssent Platform | Acesso",
  description: "Sua plataforma para desenvolver, operar e evoluir.",
};

interface HomePageProps {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}

export default async function HomePage({ searchParams }: HomePageProps) {
  const resolvedSearchParams = await searchParams;
  const redirectParam =
    typeof resolvedSearchParams.redirect === "string"
      ? resolvedSearchParams.redirect
      : undefined;
  const safeRedirect = sanitizeRedirectUrl(redirectParam, "/dashboard");

  return (
    <AuthShell>
      <LoginEntryView redirectTo={safeRedirect} />
    </AuthShell>
  );
}
