import type { Metadata } from "next";
import { ForgotPasswordForm } from "@/components/auth/forgot-password-form";

export const metadata: Metadata = {
  title: "Recuperar Senha | DevEssent Platform",
  description: "Recuperação de acesso e redefinição de senha da plataforma DevEssent.",
};

export default function RecuperarSenhaPage() {
  return (
    <div className="space-y-7">
      <header className="space-y-3">
        <span
          aria-hidden="true"
          className="block h-[4px] w-10 rounded-full bg-[#8B4CF7] dark:bg-[#B788FF]"
        />
        <h1 className="font-display text-[1.85rem] sm:text-[2.1rem] font-bold tracking-[-0.03em] text-[#140C24] dark:text-white leading-[1.08]">
          Recuperação de Acesso
        </h1>
        <p className="text-[14.5px] text-[#5B516E] dark:text-[#CFC5E6] leading-relaxed">
          Informe seu e-mail corporativo para receber as instruções de recuperação.
        </p>
      </header>

      <ForgotPasswordForm />
    </div>
  );
}
