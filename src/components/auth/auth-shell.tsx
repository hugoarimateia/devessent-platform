"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Pause, Play, X, Sparkles, Mail, ShieldCheck } from "lucide-react";
import { BrandLogo } from "@/components/brand/brand-logo";
import { ThemeToggle } from "@/components/theme/theme-toggle";

interface AuthShellProps {
  children: React.ReactNode;
}

/**
 * Contexto compartilhado entre AuthShell e os formulários de autenticação
 * para garantir que erros de login mantenham o card aberto sem reiniciar a animação 3D.
 */
interface AuthRevealContextValue {
  isPanelOpen: boolean;
  openPanel: () => void;
  closePanel: () => void;
  focusTriggerNonce: number;
}

const AuthRevealContext = React.createContext<AuthRevealContextValue>({
  isPanelOpen: true,
  openPanel: () => {},
  closePanel: () => {},
  focusTriggerNonce: 0,
});

export function useAuthReveal() {
  return React.useContext(AuthRevealContext);
}

/**
 * Moldura Full-Bleed Oficial — Hero Minimalista V4.4 (DevEssent Platform)
 *
 * - Reproduz com fidelidade exata as referências oficiais Dark e Light em
 *   HTML/CSS/React acessíveis e responsivos, sem redesenhar o astronauta nem a logo.
 * - Estado A (Inicial em `/` e `/login`): formulário oculto e fora da ordem de foco;
 *   exibe apenas a arte oficial do astronauta em flutuação contínua por CSS
 *   (`.v43-hero-float-stage`, zero WebGL / zero órbitas), marca oficial,
 *   "Entrar", "Ainda não é um de nós?", seletor de tema e assinatura editorial.
 * - Estado B (Ao clicar em "Entrar"): card surge à direita com animação de descida em
 *   perspectiva 3D, movendo foco ao e-mail corporativo.
 * - Rotas de recuperação (/recuperar-senha, /redefinir-senha) abrem diretamente no Estado B.
 * - "Ainda não é um de nós?" abre `<dialog>` nativo acessível (com `closedby="any"` e fallback
 *   Safari) explicando acesso por convite corporativo — sem inventar cadastro público falso.
 */
export function AuthShell({ children }: AuthShellProps) {
  const pathname = usePathname();
  const isLoginRoute = pathname === "/login" || pathname === "/";

  // Estado inicial em /login: estritamente FECHADO (Estado A).
  // Em /recuperar-senha e /redefinir-senha: aberto diretamente para não bloquear fluxos de recuperação.
  const [isPanelOpen, setIsPanelOpen] = React.useState(!isLoginRoute);
  const [animGeneration, setAnimGeneration] = React.useState(0);
  const [focusTriggerNonce, setFocusTriggerNonce] = React.useState(0);
  const [isFloatPaused, setIsFloatPaused] = React.useState(false);

  const entrarButtonRef = React.useRef<HTMLButtonElement | null>(null);
  const inviteDialogRef = React.useRef<HTMLDialogElement | null>(null);
  const invitePressedOutsideRef = React.useRef(false);
  const inviteTitleId = React.useId();

  // Sincroniza quando o usuário navega entre /login e /recuperar-senha
  React.useEffect(() => {
    if (!isLoginRoute) {
      setIsPanelOpen(true);
    }
  }, [isLoginRoute]);

  const openPanel = React.useCallback(() => {
    setIsPanelOpen((wasOpen) => {
      if (!wasOpen) {
        setAnimGeneration((g) => g + 1);
      }
      return true;
    });
    setFocusTriggerNonce((n) => n + 1);
  }, []);

  const closePanel = React.useCallback(() => {
    if (!isLoginRoute) return;
    setIsPanelOpen(false);
    // Retorna foco com segurança ao botão "Entrar"
    requestAnimationFrame(() => {
      entrarButtonRef.current?.focus();
    });
  }, [isLoginRoute]);

  // Fechar card de login via Escape (apenas quando nenhum <dialog> nativo estiver aberto)
  React.useEffect(() => {
    if (!isPanelOpen || !isLoginRoute) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (inviteDialogRef.current?.open) return;
      closePanel();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isPanelOpen, isLoginRoute, closePanel]);

  const openInviteDialog = () => {
    const dialog = inviteDialogRef.current;
    if (dialog && !dialog.open) {
      dialog.showModal();
    }
  };

  const closeInviteDialog = () => {
    const dialog = inviteDialogRef.current;
    if (dialog && dialog.open) {
      dialog.returnValue = "";
      dialog.close();
    }
  };

  const isPointerOutsideDialog = (e: React.PointerEvent<HTMLDialogElement>) => {
    const dialog = inviteDialogRef.current;
    if (!dialog) return false;
    const rect = dialog.getBoundingClientRect();
    return (
      e.clientX < rect.left ||
      e.clientX > rect.right ||
      e.clientY < rect.top ||
      e.clientY > rect.bottom
    );
  };

  const contextValue = React.useMemo(
    () => ({ isPanelOpen, openPanel, closePanel, focusTriggerNonce }),
    [isPanelOpen, openPanel, closePanel, focusTriggerNonce]
  );

  return (
    <AuthRevealContext.Provider value={contextValue}>
      <div
        data-devessent-shell="auth"
        data-login-state={isPanelOpen ? "expanded" : "initial"}
        className="relative min-h-[100dvh] w-full lg:overflow-x-clip bg-[#F8F3FB] dark:bg-[#090612] text-[#140C24] dark:text-[#F6F2FF] flex flex-col justify-between"
      >
        {/* ================= CAMADA 1: HERO MINIMALISTA OFICIAL EM FLUTUAÇÃO SUAVE (CSS COMPOSITOR) ================= */}
        <div
          aria-hidden="true"
          className="pointer-events-none select-none fixed inset-0 lg:absolute z-[1] overflow-hidden"
        >
          <div
            data-astronaut-float-stage="true"
            data-float-paused={String(isFloatPaused)}
            className={`v43-hero-float-stage relative h-full w-full ${
              isFloatPaused ? "v43-hero-float-paused" : ""
            }`}
          >
            {/* Versão Light Oficial (02_LOGIN_LIGHT_EXATO_SEM_REDESENHO — traje branco/prata) */}
            <picture className="block h-full w-full dark:hidden">
              <source srcSet="/images/auth/login-hero-light.webp" type="image/webp" />
              <img
                src="/images/auth/login-hero-light.png"
                alt=""
                width={1672}
                height={941}
                fetchPriority="high"
                decoding="async"
                draggable={false}
                className="h-full w-full object-cover object-[34%_center] lg:object-center"
              />
            </picture>

            {/* Versão Dark Oficial (01_LOGIN_DARK_EXATO_SEM_REDESENHO — traje espacial escuro) */}
            <picture className="hidden h-full w-full dark:block">
              <source srcSet="/images/auth/login-hero-dark.webp" type="image/webp" />
              <img
                src="/images/auth/login-hero-dark.png"
                alt=""
                width={1672}
                height={941}
                fetchPriority="high"
                decoding="async"
                draggable={false}
                className="h-full w-full object-cover object-[34%_center] lg:object-center"
              />
            </picture>
          </div>

          {/* Scrim discreto apenas no mobile (< lg): melhora leitura editorial no Estado A e foco no Estado B */}
          <div className="lg:hidden absolute inset-x-0 bottom-0 h-[56%] z-[5] bg-gradient-to-t from-[#F8F3FB]/90 via-[#F8F3FB]/50 to-transparent dark:from-[#090612]/85 dark:via-[#090612]/45 dark:to-transparent" />
          {isPanelOpen && (
            <div className="lg:hidden absolute inset-0 z-[6] bg-[#F8F3FB]/60 dark:bg-[#090612]/65 backdrop-blur-[2px] transition-opacity duration-300" />
          )}
        </div>

        {/* ================= CAMADA 3: TOPBAR MINIMALISTA OFICIAL (REFS 01 & 02) ================= */}
        <header className="relative z-30 w-full px-3.5 sm:px-8 lg:px-14 pt-[max(1.25rem,env(safe-area-inset-top))] sm:pt-7 pb-3">
          <div className="mx-auto max-w-[1600px] flex items-center justify-between gap-1.5 sm:gap-4">
            {/* Esquerda: Logotipo oficial imutável + separador + PLATFORM */}
            <Link
              href={pathname === "/" ? "/" : "/login"}
              onClick={(e) => {
                if (isLoginRoute && isPanelOpen) {
                  e.preventDefault();
                  closePanel();
                }
              }}
              aria-label="DevEssent Platform"
              className="inline-flex items-center gap-3 sm:gap-3.5 min-w-0 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7C3AED] dark:focus-visible:ring-[#B788FF] rounded-lg"
            >
              <span className="max-[379px]:hidden inline-flex items-center">
                <BrandLogo size="lg" />
              </span>
              <span className="hidden max-[379px]:inline-flex items-center">
                <BrandLogo compact size="sm" />
              </span>
              <span
                aria-hidden="true"
                className="hidden sm:inline-block h-5 w-px bg-[#21152F]/20 dark:bg-white/20"
              />
              <span className="hidden sm:inline-block font-sans text-[11px] font-medium uppercase tracking-[0.28em] text-[#4A3D61] dark:text-[#C8BFE0]/85">
                PLATFORM
              </span>
            </Link>

            {/* Direita: Entrar | Ainda não é um de nós? + ThemeToggle discreto */}
            <nav
              aria-label="Ações de acesso"
              className="flex items-center gap-1.5 sm:gap-5 shrink-0"
            >
              {isLoginRoute ? (
                <button
                  ref={entrarButtonRef}
                  type="button"
                  onClick={openPanel}
                  aria-expanded={isPanelOpen}
                  aria-controls="devessent-login-panel"
                  className="group relative inline-flex flex-col items-center justify-center min-h-[44px] sm:min-h-0 px-2 sm:px-1.5 py-1 text-[14px] sm:text-[15px] font-semibold tracking-[-0.01em] text-[#140C24] dark:text-[#FFFFFF] hover:text-[#713AC7] dark:hover:text-[#D5B8FF] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7C3AED] dark:focus-visible:ring-[#B788FF] rounded-md"
                >
                  <span>Entrar</span>
                  <span
                    aria-hidden="true"
                    className={`mt-1 h-[2.5px] rounded-full bg-[#7C3AED] dark:bg-[#B788FF] transition-all duration-300 ${
                      isPanelOpen
                        ? "w-full opacity-100"
                        : "w-7 opacity-80 group-hover:w-full group-hover:opacity-100"
                    }`}
                  />
                </button>
              ) : (
                <Link
                  href="/login"
                  className="relative inline-flex flex-col items-center justify-center px-1.5 py-1 text-[14px] sm:text-[15px] font-semibold tracking-[-0.01em] text-[#140C24] dark:text-[#FFFFFF] hover:text-[#713AC7] dark:hover:text-[#D5B8FF] transition-colors rounded-md"
                >
                  <span>Entrar</span>
                  <span
                    aria-hidden="true"
                    className="mt-1 h-[2.5px] w-7 rounded-full bg-[#7C3AED] dark:bg-[#B788FF] opacity-80"
                  />
                </Link>
              )}

              <span
                aria-hidden="true"
                className="hidden sm:inline-block h-4 w-px bg-[#21152F]/20 dark:bg-white/20"
              />

              <button
                type="button"
                onClick={openInviteDialog}
                className="hidden md:inline-flex items-center px-1.5 py-1 text-[14px] font-medium text-[#4A3D61] dark:text-[#DCD4EE]/85 hover:text-[#140C24] dark:hover:text-white transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7C3AED] dark:focus-visible:ring-[#B788FF] rounded-md"
              >
                Ainda não é um de nós?
              </button>

              <div className="pl-1">
                <ThemeToggle compact />
              </div>
            </nav>
          </div>
        </header>

        {/* ================= CAMADA 4: PALCO PRINCIPAL (ESQUERDA EDITORIAL + DIREITA CARD 3D) ================= */}
        <main
          className={`relative z-20 flex-1 w-full px-5 sm:px-8 lg:px-14 flex flex-col lg:justify-center ${
            isPanelOpen
              ? "justify-start pt-3 pb-8 sm:pt-4 sm:pb-10 lg:pt-2"
              : "justify-end pt-2 pb-7 sm:pb-10"
          }`}
        >
          <div className="mx-auto w-full max-w-[1600px] flex-1 flex flex-col lg:grid lg:grid-cols-12 lg:items-center gap-6 lg:gap-8">
            {/* Coluna Esquerda — Assinatura Oficial sobre o Astronauta (Refs 01 & 02) */}
            <section
              aria-label="Apresentação DevEssent Platform"
              className={`lg:col-span-6 xl:col-span-7 flex flex-col justify-end self-stretch pb-2 lg:pb-6 ${
                isPanelOpen ? "hidden sm:flex" : "flex flex-1"
              }`}
            >
              <div className="mt-auto max-w-[440px] space-y-4">
                <div className="space-y-0.5">
                  <p className="font-display text-[2.35rem] sm:text-[3.1rem] xl:text-[3.75rem] font-bold tracking-[-0.035em] leading-[0.98] text-[#140C24] dark:text-white">
                    DevEssent
                  </p>
                  <p className="font-display text-[2.35rem] sm:text-[3.1rem] xl:text-[3.75rem] font-bold tracking-[-0.035em] leading-[0.98] text-[#7A3BE8] dark:text-[#B788FF]">
                    Platform
                  </p>
                </div>

                <span
                  aria-hidden="true"
                  className="block h-[3.5px] w-10 rounded-full bg-[#7A3BE8] dark:bg-[#B788FF]"
                />

                <p className="text-[15px] sm:text-[17px] xl:text-[18px] font-normal leading-[1.48] text-[#2F2442]/90 dark:text-[#E7DFF7]/85 max-w-[30ch]">
                  Seu espaço para desenvolver, operar e evoluir.
                </p>

                {/* Mobile: CTA discreto no Estado A caso o usuário prefira tocar na área principal */}
                {isLoginRoute && !isPanelOpen && (
                  <div className="pt-2 flex flex-wrap items-center gap-3 md:hidden">
                    <button
                      type="button"
                      onClick={openPanel}
                      className="inline-flex items-center justify-center min-h-[46px] px-6 rounded-[14px] bg-gradient-to-r from-[#B788FF] to-[#C8A1FF] text-[#120A20] text-sm font-semibold shadow-[0_12px_28px_-10px_rgba(124,58,237,0.55)] active:scale-[0.99] transition-transform cursor-pointer"
                    >
                      Entrar na plataforma
                    </button>
                    <button
                      type="button"
                      onClick={openInviteDialog}
                      className="text-xs font-medium text-[#4A3D61] dark:text-[#D5CCE8]/85 underline underline-offset-4 cursor-pointer"
                    >
                      Ainda não é um de nós?
                    </button>
                  </div>
                )}
              </div>
            </section>

            {/* Coluna Direita — Estado A: Espaço aberto | Estado B: Card com Descida em Perspectiva 3D */}
            <div className="lg:col-span-6 xl:col-span-5 flex items-center justify-center lg:justify-end v4-login-perspective">
              {isPanelOpen && (
                <div
                  key={animGeneration}
                  id="devessent-login-panel"
                  data-login-card="open"
                  className="v4-login-card-3d relative w-full max-w-[492px] rounded-[24px] border border-[#21152F]/[0.11] dark:border-white/[0.14] bg-white/90 dark:bg-[#140E22]/80 backdrop-blur-2xl px-6 py-8 sm:px-10 sm:py-11 shadow-[0_28px_72px_-24px_rgba(45,20,98,0.18),inset_0_1px_0_rgba(255,255,255,0.92)] dark:shadow-[0_36px_96px_-24px_rgba(0,0,0,0.88),inset_0_1px_0_rgba(255,255,255,0.09)]"
                >
                  {/* Botão discreto para recolher o card (apenas em /login) */}
                  {isLoginRoute && (
                    <button
                      type="button"
                      onClick={closePanel}
                      aria-label="Fechar painel de acesso"
                      title="Voltar à tela inicial"
                      className="absolute top-3.5 right-3.5 sm:top-5 sm:right-5 inline-flex items-center justify-center w-11 h-11 sm:w-8 sm:h-8 rounded-full text-[#665D73] hover:text-[#140C24] hover:bg-[#21152F]/[0.06] dark:text-[#B9AEC9]/75 dark:hover:text-white dark:hover:bg-white/[0.08] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7C3AED] dark:focus-visible:ring-[#B788FF]"
                    >
                      <X className="w-4 h-4" aria-hidden="true" />
                    </button>
                  )}

                  {children}
                </div>
              )}
            </div>
          </div>
        </main>

        {/* ================= CONTROLE DISCRETO WCAG 2.2.2 DE ANIMAÇÃO DO HERO ================= */}
        <div className="relative z-30 px-5 sm:px-8 lg:px-14 pb-[max(1rem,env(safe-area-inset-bottom))] flex items-center justify-between gap-4 pointer-events-none">
          <span className="sr-only">Hero flutuante oficial da DevEssent Platform</span>
          <div className="ml-auto pointer-events-auto flex items-center gap-2">
            <button
              type="button"
              onClick={() => setIsFloatPaused((prev) => !prev)}
              aria-label={
                isFloatPaused
                  ? "Retomar animação"
                  : "Pausar animação"
              }
              title={
                isFloatPaused
                  ? "Retomar animação de flutuação do astronauta"
                  : "Pausar animação de flutuação do astronauta"
              }
              className="inline-flex items-center justify-center gap-1.5 min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 sm:h-7 px-3 sm:px-2.5 rounded-full border border-[#21152F]/15 dark:border-white/15 bg-white/75 dark:bg-[#140E22]/80 backdrop-blur-md text-[11px] font-medium text-[#4A3D61] dark:text-[#C8BFE0]/85 hover:text-[#140C24] dark:hover:text-white hover:border-[#7C3AED]/40 dark:hover:border-[#B788FF]/45 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7C3AED] dark:focus-visible:ring-[#B788FF]"
            >
              {isFloatPaused ? (
                <Play className="w-3 h-3" aria-hidden="true" />
              ) : (
                <Pause className="w-3 h-3" aria-hidden="true" />
              )}
              <span className="hidden sm:inline">
                {isFloatPaused ? "Retomar animação" : "Pausar animação"}
              </span>
            </button>
          </div>
        </div>

        {/* ================= DIALOG NATIVO: "Ainda não é um de nós?" (SEM CADASTRO FALSO) ================= */}
        <dialog
          ref={inviteDialogRef}
          aria-labelledby={inviteTitleId}
          {...({ closedby: "any" } as Record<string, string>)}
          onPointerDown={(e) => {
            if (!("closedBy" in HTMLDialogElement.prototype)) {
              invitePressedOutsideRef.current = isPointerOutsideDialog(e);
            }
          }}
          onPointerUp={(e) => {
            if (
              !("closedBy" in HTMLDialogElement.prototype) &&
              invitePressedOutsideRef.current &&
              isPointerOutsideDialog(e)
            ) {
              closeInviteDialog();
            }
            invitePressedOutsideRef.current = false;
          }}
          className="m-auto w-[min(92vw,460px)] rounded-[22px] border border-[#21152F]/12 dark:border-white/15 bg-white dark:bg-[#140E22] text-[#140C24] dark:text-[#F6F2FF] p-0 shadow-[0_32px_90px_-24px_rgba(11,7,20,0.45)]"
        >
          <div className="p-6 sm:p-7 space-y-5">
            <div className="flex items-start justify-between gap-4">
              <div className="space-y-2">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#F2EBFA] dark:bg-[#231A36] text-[#713AC7] dark:text-[#D5B8FF] border border-[#DAD0E8] dark:border-[#3F3256]">
                  <Sparkles className="w-3 h-3" aria-hidden="true" />
                  <span>Acesso Corporativo DevEssent</span>
                </span>
                <h2
                  id={inviteTitleId}
                  className="font-display text-xl font-bold tracking-[-0.02em] text-[#140C24] dark:text-white"
                >
                  Acesso por convite e implantação
                </h2>
              </div>

              <button
                type="button"
                onClick={closeInviteDialog}
                aria-label="Fechar janela informativa"
                className="inline-flex items-center justify-center w-8 h-8 rounded-full text-[#665D73] hover:text-[#140C24] hover:bg-[#F2EBFA] dark:text-[#B9AEC9] dark:hover:text-white dark:hover:bg-[#231A36] transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <p className="text-sm leading-relaxed text-[#4A3D61] dark:text-[#C8BFE0]">
              A <strong className="text-[#140C24] dark:text-white">DevEssent Platform</strong> é um
              ambiente SaaS multiempresa provisionado exclusivamente para clientes parceiros e
              equipes convidadas. Não há cadastro público aberto neste portal.
            </p>

            <div className="space-y-2.5 rounded-2xl border border-[#DAD0E8] dark:border-[#3F3256] bg-[#F8F6FC] dark:bg-[#0E091A] p-4 text-xs text-[#4A3D61] dark:text-[#C8BFE0]">
              <div className="flex items-start gap-2.5">
                <ShieldCheck className="w-4 h-4 text-[#713AC7] dark:text-[#B788FF] shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  <strong className="text-[#140C24] dark:text-white">Já faz parte de uma empresa cliente?</strong>{" "}
                  Solicite ao proprietário ou gestor o envio de um link seguro de convite corporativo.
                </span>
              </div>
              <div className="flex items-start gap-2.5">
                <Mail className="w-4 h-4 text-[#713AC7] dark:text-[#B788FF] shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  <strong className="text-[#140C24] dark:text-white">Quer levar sua empresa para a DevEssent?</strong>{" "}
                  Fale com nossa equipe comercial em{" "}
                  <a
                    href="mailto:devessent@outlook.com"
                    className="font-semibold text-[#713AC7] dark:text-[#D5B8FF] underline underline-offset-2"
                  >
                    devessent@outlook.com
                  </a>
                  .
                </span>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                autoFocus
                onClick={closeInviteDialog}
                className="min-h-[40px] px-4 rounded-xl border border-[#DAD0E8] dark:border-[#3F3256] bg-white dark:bg-[#231A36] text-xs font-semibold text-[#21152F] dark:text-[#F7F2FF] hover:bg-[#F2EBFA] dark:hover:bg-[#2F2347] transition-colors cursor-pointer"
              >
                Entendi
              </button>
              {isLoginRoute && (
                <button
                  type="button"
                  onClick={() => {
                    closeInviteDialog();
                    openPanel();
                  }}
                  className="min-h-[40px] px-4 rounded-xl bg-[#B788FF] hover:bg-[#C69EFF] text-[#11091F] text-xs font-semibold transition-colors cursor-pointer"
                >
                  Já tenho conta · Entrar
                </button>
              )}
            </div>
          </div>
        </dialog>
      </div>
    </AuthRevealContext.Provider>
  );
}
