"use client";

import * as React from "react";
import Link from "next/link";
import { Lock, Eye, EyeOff, AlertCircle } from "lucide-react";
import { resetPasswordAction } from "@/app/actions/auth.actions";

export function ResetPasswordForm() {
  const [password, setPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [showPassword, setShowPassword] = React.useState(false);
  const [isPending, startTransition] = React.useTransition();
  const [error, setError] = React.useState<string | null>(null);

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isPending) return;

    if (password !== confirmPassword) {
      setError("As senhas informadas não coincidem.");
      return;
    }

    if (password.length < 6) {
      setError("A senha deve conter no mínimo 6 caracteres.");
      return;
    }

    setError(null);

    const formData = new FormData();
    formData.append("password", password);
    formData.append("confirmPassword", confirmPassword);

    startTransition(async () => {
      try {
        const result = await resetPasswordAction(null, formData);
        if (result && !result.success) {
          setError(result.error || "Falha ao redefinir a senha.");
        }
      } catch (err: unknown) {
        if (
          err &&
          typeof err === "object" &&
          "digest" in err &&
          typeof (err as { digest: string }).digest === "string" &&
          (err as { digest: string }).digest.startsWith("NEXT_REDIRECT")
        ) {
          throw err;
        }
        setError("Erro de comunicação ao atualizar senha. Tente novamente.");
      }
    });
  };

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
          htmlFor="password"
          className="block text-[13.5px] font-medium text-[#21152F] dark:text-[#F0E9FF]/90"
        >
          Nova Senha
        </label>
        <div className="group relative">
          <input
            id="password"
            name="password"
            type={showPassword ? "text" : "password"}
            autoComplete="new-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={isPending}
            placeholder="No mínimo 6 caracteres"
            className="login-input w-full min-h-[50px] pl-11 pr-12 py-2.5 rounded-[13px] border border-[#21152F]/[0.14] dark:border-white/[0.14] bg-[#F4F0F9] dark:bg-[#1B142C]/85 text-[#140C24] dark:text-[#F7F2FF] text-sm focus:outline-none focus:bg-white dark:focus:bg-[#201735] focus:border-[#713AC7] dark:focus:border-[#B788FF] focus:ring-[3px] focus:ring-[#B788FF]/24"
          />
          <Lock className="w-[17px] h-[17px] text-[#786D88] dark:text-[#B9AEC9]/60 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <button
            type="button"
            onClick={() => setShowPassword(!showPassword)}
            aria-label={showPassword ? "Ocultar senha" : "Exibir senha"}
            className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex items-center justify-center w-9 h-9 rounded-lg text-[#786D88] hover:text-[#140C24] dark:text-[#B9AEC9]/65 dark:hover:text-white transition-colors cursor-pointer"
          >
            {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          </button>
        </div>
      </div>

      <div className="space-y-2">
        <label
          htmlFor="confirmPassword"
          className="block text-[13.5px] font-medium text-[#21152F] dark:text-[#F0E9FF]/90"
        >
          Confirmar Nova Senha
        </label>
        <div className="group relative">
          <input
            id="confirmPassword"
            name="confirmPassword"
            type={showPassword ? "text" : "password"}
            autoComplete="new-password"
            required
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            disabled={isPending}
            placeholder="Repita a nova senha"
            className="login-input w-full min-h-[50px] pl-11 pr-4 py-2.5 rounded-[13px] border border-[#21152F]/[0.14] dark:border-white/[0.14] bg-[#F4F0F9] dark:bg-[#1B142C]/85 text-[#140C24] dark:text-[#F7F2FF] text-sm focus:outline-none focus:bg-white dark:focus:bg-[#201735] focus:border-[#713AC7] dark:focus:border-[#B788FF] focus:ring-[3px] focus:ring-[#B788FF]/24"
          />
          <Lock className="w-[17px] h-[17px] text-[#786D88] dark:text-[#B9AEC9]/60 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        </div>
      </div>

      <button
        type="submit"
        disabled={isPending || !password || !confirmPassword}
        className="w-full min-h-[52px] px-6 py-3 rounded-[14px] inline-flex items-center justify-center gap-2 bg-gradient-to-r from-[#B889FF] via-[#C39BFF] to-[#CDA9FF] hover:from-[#C195FF] hover:to-[#D5B6FF] text-[#11081F] text-sm font-semibold shadow-[0_14px_34px_-12px_rgba(167,118,255,0.65)] disabled:opacity-55 disabled:cursor-not-allowed cursor-pointer transition-all"
      >
        {isPending ? "Atualizando..." : "Definir Nova Senha"}
      </button>

      <div className="pt-1">
        <Link
          href="/login"
          className="inline-flex items-center text-xs font-medium text-[#5B516E] hover:text-[#140C24] dark:text-[#B9AEC9] dark:hover:text-white transition-colors"
        >
          Cancelar e retornar ao login
        </Link>
      </div>
    </form>
  );
}
