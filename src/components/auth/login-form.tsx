"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRight, Eye, EyeOff, Lock, Mail, AlertCircle } from "lucide-react";
import { loginAction, type ActionState } from "@/app/actions/auth.actions";
import { useAuthReveal } from "./auth-shell";

interface LoginFormProps {
  redirectTo?: string;
}

/**
 * Formulário de Autenticação — Redesign Definitivo V4
 *
 * Fidelidade absoluta às referências oficiais 01 (Dark) e 02 (Light):
 * - Rótulos: "E-mail corporativo" e "Senha"
 * - Link "Esqueceu a senha?" alinhado à direita logo abaixo do campo Senha
 * - CTA lilás institucional "Entrar na plataforma →"
 * - 100% da lógica real de autenticação preservada (`loginAction`, `useActionState`,
 *   cookies/sessão Supabase, rate-limit, RBAC e redirects seguros).
 */
export function LoginForm({ redirectTo }: LoginFormProps) {
  const { isPanelOpen, openPanel, focusTriggerNonce } = useAuthReveal();
  const emailInputRef = React.useRef<HTMLInputElement | null>(null);

  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [showPassword, setShowPassword] = React.useState(false);
  const [state, formAction, isPending] = React.useActionState<ActionState | null, FormData>(
    loginAction,
    null
  );

  // Garante que qualquer erro de autenticação mantenha o card aberto sem resetar a animação
  React.useEffect(() => {
    if (state && !state.success && !isPanelOpen) {
      openPanel();
    }
  }, [state, isPanelOpen, openPanel]);

  // Move foco com segurança ao campo de e-mail ao concluir a revelação 3D no desktop
  // (no mobile evita abertura abrupta do teclado e bloqueio de rolagem automática)
  React.useEffect(() => {
    if (!isPanelOpen || focusTriggerNonce === 0) return;
    if (typeof window === "undefined") return;
    if (!window.matchMedia("(min-width: 1024px)").matches) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timer = window.setTimeout(
      () => {
        emailInputRef.current?.focus({ preventScroll: true });
      },
      reduced ? 20 : 880
    );
    return () => window.clearTimeout(timer);
  }, [isPanelOpen, focusTriggerNonce]);

  const emailFieldError = state?.fieldErrors?.email?.[0];
  const passwordFieldError = state?.fieldErrors?.password?.[0];

  return (
    <form
      action={formAction}
      className="space-y-5"
      noValidate
      aria-busy={isPending || undefined}
    >
      {state && !state.success && state.error && (
        <div
          role="alert"
          aria-live="assertive"
          className="p-3.5 rounded-[14px] border border-red-500/35 bg-red-500/[0.09] text-red-700 dark:text-red-300 text-[13px] flex items-start gap-2.5"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span className="leading-relaxed font-medium">{state.error}</span>
        </div>
      )}

      {redirectTo && <input type="hidden" name="redirect" value={redirectTo} />}

      {/* Campo 1: E-mail corporativo */}
      <div className="space-y-2">
        <label
          htmlFor="email"
          className="block text-[13.5px] font-medium tracking-[-0.01em] text-[#21152F] dark:text-[#F0E9FF]/90"
        >
          E-mail corporativo
        </label>
        <div className="group relative">
          <input
            ref={emailInputRef}
            id="email"
            name="email"
            type="email"
            inputMode="email"
            enterKeyHint="next"
            autoComplete="username"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            required
            aria-invalid={emailFieldError ? "true" : undefined}
            aria-describedby={emailFieldError ? "login-email-error" : undefined}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            disabled={isPending}
            placeholder="seu.email@empresa.com.br"
            className={[
              "login-input w-full min-h-[50px] pl-11 pr-4 py-2.5 rounded-[13px] border text-[16px] sm:text-[14.5px] leading-normal",
              "bg-[#F4F0F9] dark:bg-[#1B142C]/85 text-[#140C24] dark:text-[#F7F2FF]",
              "placeholder:text-[#786D88]/80 dark:placeholder:text-[#B9AEC9]/50",
              "transition-[border-color,background-color,box-shadow] duration-200 ease-out",
              "focus:outline-none focus:bg-white dark:focus:bg-[#201735]",
              "disabled:opacity-55 disabled:cursor-not-allowed",
              emailFieldError
                ? "border-red-500/80 focus:border-red-500 focus:ring-[3px] focus:ring-red-500/20"
                : "border-[#21152F]/[0.14] dark:border-white/[0.14] hover:border-[#713AC7]/45 dark:hover:border-[#B788FF]/45 focus:border-[#713AC7] dark:focus:border-[#B788FF] focus:ring-[3px] focus:ring-[#B788FF]/25",
            ].join(" ")}
          />
          <Mail
            aria-hidden="true"
            className="w-[17px] h-[17px] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none text-[#786D88] dark:text-[#B9AEC9]/60 transition-colors duration-200 group-focus-within:text-[#713AC7] dark:group-focus-within:text-[#B788FF]"
          />
        </div>
        {emailFieldError && (
          <p id="login-email-error" className="text-xs text-red-600 dark:text-red-300">
            {emailFieldError}
          </p>
        )}
      </div>

      {/* Campo 2: Senha + "Esqueceu a senha?" alinhado à direita abaixo do campo (exato às Refs 01 & 02) */}
      <div className="space-y-2">
        <label
          htmlFor="password"
          className="block text-[13.5px] font-medium tracking-[-0.01em] text-[#21152F] dark:text-[#F0E9FF]/90"
        >
          Senha
        </label>

        <div className="group relative">
          <input
            id="password"
            name="password"
            type={showPassword ? "text" : "password"}
            enterKeyHint="done"
            autoComplete="current-password"
            required
            aria-invalid={passwordFieldError ? "true" : undefined}
            aria-describedby={passwordFieldError ? "login-password-error" : undefined}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={isPending}
            placeholder="••••••••"
            className={[
              "login-input w-full min-h-[50px] pl-11 pr-12 py-2.5 rounded-[13px] border text-[16px] sm:text-[14.5px] leading-normal",
              "bg-[#F4F0F9] dark:bg-[#1B142C]/85 text-[#140C24] dark:text-[#F7F2FF]",
              "placeholder:text-[#786D88]/80 dark:placeholder:text-[#B9AEC9]/50",
              "transition-[border-color,background-color,box-shadow] duration-200 ease-out",
              "focus:outline-none focus:bg-white dark:focus:bg-[#201735]",
              "disabled:opacity-55 disabled:cursor-not-allowed",
              passwordFieldError
                ? "border-red-500/80 focus:border-red-500 focus:ring-[3px] focus:ring-red-500/20"
                : "border-[#21152F]/[0.14] dark:border-white/[0.14] hover:border-[#713AC7]/45 dark:hover:border-[#B788FF]/45 focus:border-[#713AC7] dark:focus:border-[#B788FF] focus:ring-[3px] focus:ring-[#B788FF]/25",
            ].join(" ")}
          />
          <Lock
            aria-hidden="true"
            className="w-[17px] h-[17px] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none text-[#786D88] dark:text-[#B9AEC9]/60 transition-colors duration-200 group-focus-within:text-[#713AC7] dark:group-focus-within:text-[#B788FF]"
          />
          <button
            type="button"
            onClick={() => setShowPassword((prev) => !prev)}
            disabled={isPending}
            aria-label={showPassword ? "Ocultar senha" : "Exibir senha"}
            title={showPassword ? "Ocultar senha" : "Exibir senha"}
            className="absolute right-1.5 sm:right-2 top-1/2 -translate-y-1/2 inline-flex items-center justify-center w-11 h-11 sm:w-9 sm:h-9 rounded-lg text-[#786D88] hover:text-[#140C24] dark:text-[#B9AEC9]/65 dark:hover:text-white transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#713AC7] dark:focus-visible:ring-[#B788FF] disabled:opacity-45"
          >
            {showPassword ? (
              <EyeOff className="w-[17px] h-[17px]" aria-hidden="true" />
            ) : (
              <Eye className="w-[17px] h-[17px]" aria-hidden="true" />
            )}
          </button>
        </div>

        <div className="flex items-center justify-between gap-2 pt-0.5">
          <div>
            {passwordFieldError && (
              <p id="login-password-error" className="text-xs text-red-600 dark:text-red-300">
                {passwordFieldError}
              </p>
            )}
          </div>
          <Link
            href="/recuperar-senha"
            className="text-[12.5px] font-medium text-[#6B33CA] hover:text-[#4F21A1] dark:text-[#C49DFF] dark:hover:text-white transition-colors duration-200 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#713AC7] dark:focus-visible:ring-[#B788FF] focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-[#140E22]"
          >
            Esqueceu a senha?
          </Link>
        </div>
      </div>

      {/* CTA Principal — Exato às referências oficiais 01 & 02 */}
      <div className="pt-2">
        <button
          type="submit"
          disabled={isPending}
          className="group relative w-full min-h-[54px] px-6 py-3.5 rounded-[14px] inline-flex items-center justify-center gap-2.5 bg-gradient-to-r from-[#B889FF] via-[#C39BFF] to-[#CDA9FF] hover:from-[#C195FF] hover:to-[#D5B6FF] active:scale-[0.995] text-[#11081F] text-[15px] font-semibold tracking-[-0.01em] shadow-[0_14px_34px_-12px_rgba(167,118,255,0.65)] transition-[filter,transform,box-shadow] duration-200 ease-out cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#713AC7] dark:focus-visible:ring-[#D5B8FF] focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-[#140E22] select-none"
        >
          {isPending && (
            <svg
              className="login-spinner h-4 w-4 text-[#11081F] shrink-0"
              xmlns="http://www.w3.org/2000/svg"
              fill="none"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <circle
                className="opacity-25"
                cx="12"
                cy="12"
                r="10"
                stroke="currentColor"
                strokeWidth="3.5"
              />
              <path
                className="opacity-85"
                fill="currentColor"
                d="M4 12a8 8 0 018-8v3.5A4.5 4.5 0 007.5 12H4z"
              />
            </svg>
          )}
          <span>{isPending ? "Entrando na plataforma..." : "Entrar na plataforma"}</span>
          {!isPending && (
            <ArrowRight
              aria-hidden="true"
              className="w-4 h-4 transition-transform duration-200 ease-out group-hover:translate-x-0.5"
            />
          )}
        </button>
      </div>
    </form>
  );
}
