"use client";
/* eslint-disable @next/next/no-img-element */

import * as React from "react";
import {
  Download,
  PlusSquare,
  RefreshCw,
  Share,
  Smartphone,
  Sparkles,
  X,
} from "lucide-react";
import { usePwa } from "./pwa-provider";

const INSTALL_HINT_DISMISSED_KEY = "devessent-pwa-hint-dismissed";

/**
 * Faixa discreta, fechável e não-intrusiva apenas no mobile (`< lg`) dentro da
 * plataforma autenticada quando houver mecanismo compatível de instalação e o
 * app ainda não estiver rodando em modo standalone.
 */
export function PwaInstallHint() {
  const {
    isStandalone,
    canInstallNative,
    isIosInstallable,
    isInstalling,
    triggerInstall,
    openIosGuide,
  } = usePwa();

  const [dismissed, setDismissed] = React.useState(true);

  React.useEffect(() => {
    try {
      setDismissed(sessionStorage.getItem(INSTALL_HINT_DISMISSED_KEY) === "1");
    } catch {
      setDismissed(false);
    }
  }, []);

  if (isStandalone || dismissed || (!canInstallNative && !isIosInstallable)) {
    return null;
  }

  const handleDismiss = () => {
    setDismissed(true);
    try {
      sessionStorage.setItem(INSTALL_HINT_DISMISSED_KEY, "1");
    } catch {
      // ignora restrição de storage
    }
  };

  const handleAction = () => {
    if (canInstallNative) {
      void triggerInstall();
    } else if (isIosInstallable) {
      openIosGuide();
    }
  };

  return (
    <div
      role="region"
      aria-label="Sugestão de instalação do aplicativo"
      className="lg:hidden mb-4 rounded-[16px] border border-[var(--de-border)] bg-[var(--de-surface)] px-3.5 py-2.5 flex items-center justify-between gap-2.5 shadow-[var(--shadow-card)]"
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <img
          src="/icons/icon-72.png"
          alt=""
          width={32}
          height={32}
          className="w-8 h-8 rounded-[9px] border border-[var(--de-border)] shrink-0"
        />
        <div className="min-w-0">
          <p className="text-[12.5px] font-semibold text-[var(--de-text)] truncate">
            Instalar DevEssent
          </p>
          <p className="text-[11px] text-[var(--de-text-muted)] truncate">
            Acesso rápido na tela inicial
          </p>
        </div>
      </div>

      <div className="flex items-center gap-1 shrink-0">
        <button
          type="button"
          onClick={handleAction}
          aria-disabled={isInstalling ? "true" : undefined}
          className="min-h-[36px] px-3 rounded-full bg-[var(--de-accent)] text-[var(--de-accent-on)] text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer hover:opacity-95 transition-opacity"
        >
          <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{canInstallNative ? "Instalar" : "Como instalar"}</span>
        </button>

        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Dispensar aviso de instalação"
          className="w-9 h-9 rounded-full inline-flex items-center justify-center text-[var(--de-text-muted)] hover:text-[var(--de-text)] hover:bg-[var(--de-surface-raised)] transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

/**
 * Aviso discreto quando uma nova versão do Service Worker está instalada e
 * aguardando ativação controlada sem interromper formulários ou operações.
 */
export function PwaUpdateToast() {
  const { updateAvailable, applyUpdate, dismissUpdate } = usePwa();

  if (!updateAvailable) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      data-pwa-update-toast="visible"
      className="fixed bottom-[max(1rem,env(safe-area-inset-bottom))] right-4 left-4 sm:left-auto sm:w-[360px] z-50 rounded-[18px] border border-[var(--de-border-strong)] bg-[var(--de-surface-raised)] text-[var(--de-text)] p-4 shadow-[var(--shadow-elevated)] space-y-3"
    >
      <div className="flex items-start gap-3">
        <div className="w-9 h-9 rounded-xl bg-[var(--de-surface)] border border-[var(--de-border)] flex items-center justify-center text-[var(--de-accent)] shrink-0">
          <Sparkles className="w-4 h-4" aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-[13.5px] font-semibold text-[var(--de-text)] leading-snug">
            Uma nova versão da DevEssent está disponível.
          </p>
          <p className="mt-0.5 text-[12px] text-[var(--de-text-muted)] leading-snug">
            Atualize quando concluir sua tarefa atual para aplicar as melhorias.
          </p>
        </div>
      </div>

      <div className="flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={dismissUpdate}
          className="min-h-[38px] px-3.5 rounded-xl border border-[var(--de-border)] bg-[var(--de-surface)] text-[12px] font-medium text-[var(--de-text-secondary)] hover:text-[var(--de-text)] transition-colors cursor-pointer"
        >
          Mais tarde
        </button>
        <button
          type="button"
          onClick={applyUpdate}
          className="min-h-[38px] px-3.5 rounded-xl bg-[var(--de-accent)] text-[var(--de-accent-on)] text-[12px] font-semibold inline-flex items-center gap-1.5 hover:opacity-95 transition-opacity cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Atualizar agora</span>
        </button>
      </div>
    </div>
  );
}

/**
 * Guia minimalista para instalação manual no Safari / iOS e iPadOS.
 */
export function PwaIosInstallDialog() {
  const { iosGuideOpen, closeIosGuide } = usePwa();
  const dialogRef = React.useRef<HTMLDialogElement | null>(null);
  const pressedOutsideRef = React.useRef(false);
  const titleId = React.useId();

  React.useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (iosGuideOpen && !dialog.open) {
      dialog.showModal();
    } else if (!iosGuideOpen && dialog.open) {
      dialog.close();
    }
    return () => {
      if (dialog.open) {
        dialog.close();
      }
    };
  }, [iosGuideOpen]);

  const isPointerOutside = (e: React.PointerEvent<HTMLDialogElement>) => {
    const d = dialogRef.current;
    if (!d) return false;
    const r = d.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      {...({ closedby: "any" } as Record<string, string>)}
      onClose={closeIosGuide}
      onPointerDown={(e) => {
        if (!("closedBy" in HTMLDialogElement.prototype)) {
          pressedOutsideRef.current = isPointerOutside(e);
        }
      }}
      onPointerUp={(e) => {
        if (
          !("closedBy" in HTMLDialogElement.prototype) &&
          pressedOutsideRef.current &&
          isPointerOutside(e)
        ) {
          closeIosGuide();
        }
        pressedOutsideRef.current = false;
      }}
      className="m-auto w-[min(92vw,420px)] rounded-[22px] border border-[var(--de-border)] bg-[var(--de-surface)] text-[var(--de-text)] p-0 shadow-[var(--shadow-elevated)]"
    >
      {iosGuideOpen && (
        <div className="p-6 space-y-5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <img
                src="/icons/apple-touch-icon.png"
                alt="Ícone DevEssent"
                width={44}
                height={44}
                className="w-11 h-11 rounded-[12px] border border-[var(--de-border)] shrink-0"
              />
              <div className="min-w-0">
                <h2
                  id={titleId}
                  className="de-font-title text-[16px] font-semibold text-[var(--de-text)]"
                >
                  Instalar no iPhone ou iPad
                </h2>
                <p className="text-[12px] text-[var(--de-text-muted)]">
                  DevEssent Platform · Modo aplicativo
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={closeIosGuide}
              aria-label="Fechar instruções de instalação"
              className="inline-flex items-center justify-center w-11 h-11 rounded-full text-[var(--de-text-muted)] hover:text-[var(--de-text)] hover:bg-[var(--de-surface-raised)] transition-colors cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          <ol className="space-y-3 text-[13px] text-[var(--de-text-secondary)]">
            <li className="flex items-start gap-3 rounded-xl border border-[var(--de-border)] bg-[var(--de-surface-raised)]/60 p-3">
              <Share
                className="w-4 h-4 text-[var(--de-accent)] shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <span>
                <strong className="text-[var(--de-text)]">1. Abrir o menu Compartilhar:</strong>{" "}
                toque no ícone de compartilhamento na barra do Safari.
              </span>
            </li>
            <li className="flex items-start gap-3 rounded-xl border border-[var(--de-border)] bg-[var(--de-surface-raised)]/60 p-3">
              <PlusSquare
                className="w-4 h-4 text-[var(--de-accent)] shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <span>
                <strong className="text-[var(--de-text)]">2. Adicionar à Tela de Início:</strong>{" "}
                role as opções e toque em{" "}
                <em className="not-italic font-medium text-[var(--de-text)]">
                  Adicionar à Tela de Início
                </em>
                .
              </span>
            </li>
            <li className="flex items-start gap-3 rounded-xl border border-[var(--de-border)] bg-[var(--de-surface-raised)]/60 p-3">
              <Smartphone
                className="w-4 h-4 text-[var(--de-accent)] shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <span>
                <strong className="text-[var(--de-text)]">3. Confirmar a instalação:</strong>{" "}
                toque em <em className="not-italic font-medium text-[var(--de-text)]">Adicionar</em>{" "}
                para abrir a DevEssent como aplicativo.
              </span>
            </li>
          </ol>

          <div className="flex justify-end">
            <button
              type="button"
              autoFocus
              onClick={closeIosGuide}
              className="min-h-[44px] px-5 rounded-xl bg-[var(--de-accent)] text-[var(--de-accent-on)] text-xs font-semibold hover:opacity-95 transition-opacity cursor-pointer"
            >
              Entendi
            </button>
          </div>
        </div>
      )}
    </dialog>
  );
}
