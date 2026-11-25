"use client";

import * as React from "react";
import Link from "next/link";
import { Mail, ArrowLeft, CheckCircle2, AlertCircle } from "lucide-react";
import { forgotPasswordAction } from "@/app/actions/auth.actions";

export function ForgotPasswordForm() {
  const [email, setEmail] = React.useState("");
  const [isPending, startTransition] = React.useTransition();
  const [submitted, setSubmitted] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isPending) return;

    setError(null);

    const formData = new FormData();
    formData.append("email", email);

    startTransition(async () => {
      try {
        const result = await forgotPasswordAction(null, formData);
        if (result.success) {
          setSubmitted(true);
        } else {
          setError(result.error || "Ocorreu um erro ao processar sua solicitação.");
        }
      } catch {
        setError("Erro de comunicação ao solicitar recuperação. Tente novamente.");
      }
    });
  };

  if (submitted) {
    return (
      <div className="space-y-5 p-6 rounded-2xl border border-[#21152F]/12 dark:border-white/14 bg-[#F4F0F9] dark:bg-[#1B142C]/80">
        <div className="inline-flex items-center justify-center w-11 h-11 rounded-xl bg-[#713AC7]/12 dark:bg-[#B788FF]/18 text-[#713AC7] dark:text-[#D5B8FF] border border-[#713AC7]/25 dark:border-[#B788FF]/30">
          <CheckCircle2 className="w-5 h-5" />
        </div>

        <div className="space-y-2">
          <h2 className="font-display text-lg font-bold tracking-tight text-[#140C24] dark:text-white">
            Instruções enviadas
          </h2>
          <p className="text-sm text-[#5B516E] dark:text-[#C8BFE0] leading-relaxed">
            Se o endereço{" "}
            <span className="text-[#140C24] dark:text-white font-semibold">{email}</span> estiver
            cadastrado, enviamos um link seguro para redefinição da sua senha.
          </p>
        </div>

        <div className="pt-3 border-t border-[#21152F]/10 dark:border-white/10">
          <Link
            href="/login"
            className="inline-flex items-center text-xs font-semibold text-[#6B33CA] dark:text-[#C49DFF] hover:underline"
          >
            <ArrowLeft className="w-3.5 h-3.5 mr-1.5" />
            Voltar para o login
          </Link>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5" noValidate>
      {error && (
        <div
          role="alert"
          className="p-3.5 rounded-[14px] border border-red-500/35 bg-red-500/10 text-red-700 dark:text-red-300 text-xs flex items-start gap-2.5"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span className="leading-relaxed font-medium">{error}</span>
        </div>
      )}

      <div className="space-y-2">
        <label
          htmlFor="email"
          className="block text-[13.5px] font-medium text-[#21152F] dark:text-[#F0E9FF]/90"
        >
          E-mail Cadastrado
        </label>
        <div className="group relative">
          <input
            id="email"
            name="email"
            type="email"
            inputMode="email"
            enterKeyHint="done"
            autoComplete="email"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            disabled={isPending}
            placeholder="seu.email@empresa.com.br"
            className="login-input w-full min-h-[50px] pl-11 pr-4 py-2.5 rounded-[13px] border border-[#21152F]/[0.14] dark:border-white/[0.14] bg-[#F4F0F9] dark:bg-[#1B142C]/85 text-[#140C24] dark:text-[#F7F2FF] placeholder:text-[#786D88]/80 dark:placeholder:text-[#B9AEC9]/50 text-sm focus:outline-none focus:bg-white dark:focus:bg-[#201735] focus:border-[#713AC7] dark:focus:border-[#B788FF] focus:ring-[3px] focus:ring-[#B788FF]/24 transition-[border-color,background-color,box-shadow] duration-200"
          />
          <Mail className="w-[17px] h-[17px] text-[#786D88] dark:text-[#B9AEC9]/60 group-focus-within:text-[#713AC7] dark:group-focus-within:text-[#B788FF] transition-colors duration-200 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        </div>
        <p className="text-xs text-[#5B516E] dark:text-[#B9AEC9]/75">
          Enviaremos um link de confirmação para este e-mail.
        </p>
      </div>

      <button
        type="submit"
        disabled={isPending || !email}
        className="w-full min-h-[52px] px-6 py-3 rounded-[14px] inline-flex items-center justify-center gap-2 bg-gradient-to-r from-[#B889FF] via-[#C39BFF] to-[#CDA9FF] hover:from-[#C195FF] hover:to-[#D5B6FF] text-[#11081F] text-sm font-semibold shadow-[0_14px_34px_-12px_rgba(167,118,255,0.65)] disabled:opacity-55 disabled:cursor-not-allowed cursor-pointer transition-all"
      >
        {isPending ? "Enviando link..." : "Enviar Instruções"}
      </button>

      <div className="pt-1">
        <Link
          href="/login"
          className="inline-flex items-center text-xs font-medium text-[#5B516E] hover:text-[#140C24] dark:text-[#B9AEC9] dark:hover:text-white transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5 mr-1.5" />
          Voltar para o login
        </Link>
      </div>
    </form>
  );
}
