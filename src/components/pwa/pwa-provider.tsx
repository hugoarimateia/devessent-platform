"use client";

import * as React from "react";
import { usePathname } from "next/navigation";

interface BeforeInstallPromptEvent extends Event {
  readonly platforms?: string[];
  readonly userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
  prompt: () => Promise<void>;
}

interface NavigatorWithPwa extends Navigator {
  standalone?: boolean;
  install?: (options?: { manifest?: string; manifestId?: string }) => Promise<void>;
}

export interface PwaContextValue {
  isStandalone: boolean;
  canInstallNative: boolean;
  isIosInstallable: boolean;
  isInstalling: boolean;
  installOutcomeMessage: string | null;
  swActive: boolean;
  updateAvailable: boolean;
  iosGuideOpen: boolean;
  openIosGuide: () => void;
  closeIosGuide: () => void;
  triggerInstall: () => Promise<void>;
  applyUpdate: () => void;
  dismissUpdate: () => void;
}

const PwaContext = React.createContext<PwaContextValue>({
  isStandalone: false,
  canInstallNative: false,
  isIosInstallable: false,
  isInstalling: false,
  installOutcomeMessage: null,
  swActive: false,
  updateAvailable: false,
  iosGuideOpen: false,
  openIosGuide: () => {},
  closeIosGuide: () => {},
  triggerInstall: async () => {},
  applyUpdate: () => {},
  dismissUpdate: () => {},
});

export function usePwa() {
  return React.useContext(PwaContext);
}

function detectIosSafariFamily(): boolean {
  if (typeof navigator === "undefined" || typeof window === "undefined") {
    return false;
  }
  const ua = navigator.userAgent || "";
  const isIosDevice =
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  if (!isIosDevice) return false;
  return /AppleWebKit/i.test(ua);
}

function readStandaloneState(): boolean {
  if (typeof window === "undefined") return false;
  const mediaStandalone = window.matchMedia("(display-mode: standalone)").matches;
  const iosStandalone = Boolean((navigator as NavigatorWithPwa).standalone);
  return mediaStandalone || iosStandalone;
}

export function PwaProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() || "/";
  const isPlatformScope = !pathname.startsWith("/loja/");

  const [isStandalone, setIsStandalone] = React.useState(false);
  const [supportsWebInstall, setSupportsWebInstall] = React.useState(false);
  const [hasBeforeInstallPrompt, setHasBeforeInstallPrompt] = React.useState(false);
  const [isIosDevice, setIsIosDevice] = React.useState(false);
  const [isInstalling, setIsInstalling] = React.useState(false);
  const [installOutcomeMessage, setInstallOutcomeMessage] = React.useState<string | null>(null);
  const [iosGuideOpen, setIosGuideOpen] = React.useState(false);

  const [swActive, setSwActive] = React.useState(false);
  const [updateAvailable, setUpdateAvailable] = React.useState(false);
  const [updateDismissed, setUpdateDismissed] = React.useState(false);

  const deferredPromptRef = React.useRef<BeforeInstallPromptEvent | null>(null);
  const swRegistrationRef = React.useRef<ServiceWorkerRegistration | null>(null);
  const userApprovedUpdateRef = React.useRef(false);
  const hasReloadedRef = React.useRef(false);

  // Detecção segura no cliente: standalone, Web Install API, beforeinstallprompt, iOS e appinstalled
  React.useEffect(() => {
    if (typeof window === "undefined") return;

    setIsStandalone(readStandaloneState());
    setIsIosDevice(detectIosSafariFamily());
    setSupportsWebInstall(
      typeof Navigator !== "undefined" &&
        typeof (Navigator.prototype as NavigatorWithPwa).install === "function"
    );

    const mediaQuery = window.matchMedia("(display-mode: standalone)");
    const handleDisplayModeChange = () => {
      const standalone = readStandaloneState();
      setIsStandalone(standalone);
      if (standalone) {
        deferredPromptRef.current = null;
        setHasBeforeInstallPrompt(false);
        setSupportsWebInstall(false);
      }
    };

    const handleBeforeInstallPrompt = (event: Event) => {
      if (!isPlatformScope) return;
      event.preventDefault();
      deferredPromptRef.current = event as BeforeInstallPromptEvent;
      setHasBeforeInstallPrompt(true);
    };

    const handleAppInstalled = () => {
      deferredPromptRef.current = null;
      setHasBeforeInstallPrompt(false);
      setSupportsWebInstall(false);
      setInstallOutcomeMessage("DevEssent instalado no dispositivo.");
    };

    mediaQuery.addEventListener("change", handleDisplayModeChange);
    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener("appinstalled", handleAppInstalled);

    return () => {
      mediaQuery.removeEventListener("change", handleDisplayModeChange);
      window.removeEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
      window.removeEventListener("appinstalled", handleAppInstalled);
    };
  }, [isPlatformScope]);

  // Registro controlado e ciclo de atualização do Service Worker
  React.useEffect(() => {
    if (typeof window === "undefined" || !isPlatformScope) return;
    if (!window.isSecureContext || !("serviceWorker" in navigator)) return;

    const isProd = process.env.NODE_ENV === "production";
    const forceTest = window.location.search.includes("pwa_test=1");
    if (!isProd && !forceTest) return;

    let cancelled = false;

    const attachWaitingCheck = (reg: ServiceWorkerRegistration) => {
      if (reg.active) {
        setSwActive(true);
      }
      if (reg.waiting && navigator.serviceWorker.controller) {
        setUpdateAvailable(true);
        setUpdateDismissed(false);
      }
      reg.addEventListener("updatefound", () => {
        const nextWorker = reg.installing;
        if (!nextWorker) return;
        nextWorker.addEventListener("statechange", () => {
          if (
            nextWorker.state === "installed" &&
            navigator.serviceWorker.controller
          ) {
            setUpdateAvailable(true);
            setUpdateDismissed(false);
          } else if (nextWorker.state === "activated") {
            setSwActive(true);
          }
        });
      });
    };

    const handleControllerChange = () => {
      setSwActive(true);
      if (userApprovedUpdateRef.current && !hasReloadedRef.current) {
        hasReloadedRef.current = true;
        window.location.reload();
      }
    };

    navigator.serviceWorker.addEventListener("controllerchange", handleControllerChange);

    navigator.serviceWorker
      .register("/sw.js", { scope: "/", updateViaCache: "none" })
      .then((reg) => {
        if (cancelled) return;
        swRegistrationRef.current = reg;
        attachWaitingCheck(reg);
      })
      .catch(() => {
        // Falha silenciosa preservando funcionamento online-first da plataforma
      });

    return () => {
      cancelled = true;
      navigator.serviceWorker.removeEventListener("controllerchange", handleControllerChange);
    };
  }, [isPlatformScope]);

  const canInstallNative =
    isPlatformScope &&
    !isStandalone &&
    !isIosDevice &&
    (supportsWebInstall || hasBeforeInstallPrompt);

  const isIosInstallable = isPlatformScope && !isStandalone && isIosDevice;

  const triggerInstall = React.useCallback(async () => {
    if (isInstalling || isStandalone || !isPlatformScope) return;

    if (isIosInstallable) {
      setIosGuideOpen(true);
      return;
    }

    const nav = navigator as NavigatorWithPwa;
    const hasWebInstall =
      typeof Navigator !== "undefined" &&
      typeof (Navigator.prototype as NavigatorWithPwa).install === "function" &&
      typeof nav.install === "function";

    if (!deferredPromptRef.current && !hasWebInstall) {
      return;
    }

    setIsInstalling(true);
    try {
      if (deferredPromptRef.current) {
        // Descarta referência single-use antes de aguardar userChoice
        const promptEvent = deferredPromptRef.current;
        deferredPromptRef.current = null;
        setHasBeforeInstallPrompt(false);

        await promptEvent.prompt();
        const choice = await promptEvent.userChoice;
        setInstallOutcomeMessage(
          choice.outcome === "accepted"
            ? "Instalação confirmada."
            : "Instalação cancelada pelo usuário."
        );
      } else if (hasWebInstall && nav.install) {
        await nav.install();
        setInstallOutcomeMessage("Aplicativo instalado ou aberto.");
        setSupportsWebInstall(false);
      }
    } catch {
      setInstallOutcomeMessage("Instalação não concluída.");
    } finally {
      setIsInstalling(false);
    }
  }, [isInstalling, isStandalone, isPlatformScope, isIosInstallable]);

  const applyUpdate = React.useCallback(() => {
    const waitingWorker = swRegistrationRef.current?.waiting;
    if (!waitingWorker) {
      setUpdateAvailable(false);
      return;
    }
    userApprovedUpdateRef.current = true;
    waitingWorker.postMessage({ type: "DEVESSENT_SW_SKIP_WAITING" });
  }, []);

  const dismissUpdate = React.useCallback(() => {
    setUpdateDismissed(true);
  }, []);

  const openIosGuide = React.useCallback(() => {
    setIosGuideOpen(true);
  }, []);

  const closeIosGuide = React.useCallback(() => {
    setIosGuideOpen(false);
  }, []);

  const value = React.useMemo<PwaContextValue>(
    () => ({
      isStandalone,
      canInstallNative,
      isIosInstallable,
      isInstalling,
      installOutcomeMessage,
      swActive,
      updateAvailable: updateAvailable && !updateDismissed,
      iosGuideOpen,
      openIosGuide,
      closeIosGuide,
      triggerInstall,
      applyUpdate,
      dismissUpdate,
    }),
    [
      isStandalone,
      canInstallNative,
      isIosInstallable,
      isInstalling,
      installOutcomeMessage,
      swActive,
      updateAvailable,
      updateDismissed,
      iosGuideOpen,
      openIosGuide,
      closeIosGuide,
      triggerInstall,
      applyUpdate,
      dismissUpdate,
    ]
  );

  return <PwaContext.Provider value={value}>{children}</PwaContext.Provider>;
}
