import type { Metadata } from "next";
import { LoginForm } from "@/components/auth/login-form";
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

  return (
    <div className="space-y-7">
      <header className="space-y-3">
        <span
          aria-hidden="true"
          className="block h-[4px] w-10 rounded-full bg-[#8B4CF7] dark:bg-[#B788FF]"
        />
        <h1 className="font-display text-[2rem] sm:text-[2.25rem] font-bold tracking-[-0.03em] text-[#140C24] dark:text-white leading-[1.08]">
          Bem-vindo de volta.
        </h1>
        <p className="text-[14.5px] text-[#5B516E] dark:text-[#CFC5E6] leading-relaxed">
          Acesse sua conta e continue na DevEssent Platform.
        </p>
      </header>

      <LoginForm redirectTo={safeRedirect} />
    </div>
  );
}
