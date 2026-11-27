"use client";

import * as React from "react";
import { RefreshCw, Wifi, WifiOff } from "lucide-react";

/**
 * Tela pública de fallback sem conexão do PWA DevEssent Platform.
 * - Não armazena nem exibe nenhum dado comercial, credencial ou informação privada.
 * - Compatível com Light/Dark, desktop e celulares com safe-area.
 */
export function OfflineView() {
  const [isOnline, setIsOnline] = React.useState(false);
  const [retrying, setRetrying] = React.useState(false);

  React.useEffect(() => {
    setIsOnline(typeof navigator !== "undefined" ? navigator.onLine : false);
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  const handleRetry = () => {
    setRetrying(true);
    window.location.reload();
  };

  return (
    <main className="min-h-[100dvh] w-full bg-[#F8F3FB] dark:bg-[#090612] text-[#140C24] dark:text-[#F6F2FF] flex items-center justify-center px-5 py-10">
      <div className="w-full max-w-[440px] rounded-[24px] border border-[#21152F]/12 dark:border-white/12 bg-white/95 dark:bg-[#140E22]/95 p-7 sm:p-9 shadow-[0_28px_72px_-24px_rgba(45,20,98,0.16)] dark:shadow-[0_32px_90px_-24px_rgba(0,0,0,0.85)] text-center space-y-6">
        <div className="flex flex-col items-center gap-4">
          <picture className="dark:hidden">
            <source srcSet="/images/brand/devessent-symbol-light.webp" type="image/webp" />
            <img
              src="/images/brand/devessent-symbol-light.png"
              alt="DevEssent"
              width={48}
              height={31}
              className="h-8 w-auto object-contain"
            />
          </picture>
          <picture className="hidden dark:block">
            <source srcSet="/images/brand/devessent-symbol-dark.webp" type="image/webp" />
            <img
              src="/images/brand/devessent-symbol-dark.png"
              alt="DevEssent"
              width={48}
              height={31}
              className="h-8 w-auto object-contain"
            />
          </picture>

          <div className="w-12 h-12 rounded-2xl border border-[#7C3AED]/20 dark:border-[#B788FF]/25 bg-[#F2EBFA] dark:bg-[#231A36] flex items-center justify-center text-[#713AC7] dark:text-[#B788FF]">
            {isOnline ? (
              <Wifi className="w-5 h-5" aria-hidden="true" />
            ) : (
              <WifiOff className="w-5 h-5" aria-hidden="true" />
            )}
          </div>
        </div>

        <div className="space-y-2.5">
          <h1 className="font-display text-2xl font-bold tracking-[-0.025em] text-[#140C24] dark:text-white">
            {isOnline ? "Conexão restabelecida." : "Você está sem conexão."}
          </h1>
          <p className="text-sm leading-relaxed text-[#4A3D61] dark:text-[#C8BFE0]">
            A DevEssent Platform precisa de uma conexão com a internet para acessar
            seus dados e manter suas operações seguras.
          </p>
          <p className="text-xs text-[#665D73] dark:text-[#A69BB8]">
            Verifique sua conexão e tente novamente.
          </p>
        </div>

        <button
          type="button"
          onClick={handleRetry}
          disabled={retrying}
          className="w-full min-h-[48px] px-5 py-3 rounded-[14px] inline-flex items-center justify-center gap-2 bg-gradient-to-r from-[#B889FF] to-[#CDA9FF] hover:from-[#C195FF] hover:to-[#D5B6FF] text-[#11081F] text-sm font-semibold shadow-[0_12px_28px_-12px_rgba(167,118,255,0.6)] transition-[filter,transform] active:scale-[0.99] cursor-pointer disabled:opacity-65"
        >
          <RefreshCw
            className={`w-4 h-4 ${retrying ? "animate-spin" : ""}`}
            aria-hidden="true"
          />
          <span>{retrying ? "Reconectando..." : "Tentar novamente"}</span>
        </button>
      </div>
    </main>
  );
}
