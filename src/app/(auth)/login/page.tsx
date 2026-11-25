import type { Metadata } from "next";
import { LoginEntryView } from "@/components/auth/login-entry-view";
import { sanitizeRedirectUrl } from "@/core/auth/validations/auth.schema";

export const metadata: Metadata = {
  title: "Entrar | DevEssent Platform",
  description: "Autenticação de usuários na plataforma DevEssent.",
};

interface LoginPageProps {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const resolvedSearchParams = await searchParams;
  const redirectParam =
    typeof resolvedSearchParams.redirect === "string"
      ? resolvedSearchParams.redirect
      : undefined;
  const safeRedirect = sanitizeRedirectUrl(redirectParam, "/dashboard");

  return <LoginEntryView redirectTo={safeRedirect} />;
}
