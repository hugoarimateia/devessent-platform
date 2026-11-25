"use client";
/* eslint-disable @next/next/no-img-element */

import * as React from "react";

export interface UserAvatarProps {
  /** URL opcional de foto real do usuário. Quando ausente ou com erro, exibe a silhueta oficial V4. */
  avatarUrl?: string | null;
  /** Nome usado apenas para acessibilidade (`alt` / `aria-label`), nunca para gerar iniciais. */
  name?: string;
  size?: "xs" | "sm" | "md" | "lg";
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<UserAvatarProps["size"]>, string> = {
  xs: "w-7 h-7",
  sm: "w-8 h-8",
  md: "w-9 h-9",
  lg: "w-11 h-11",
};

const ICON_CLASSES: Record<NonNullable<UserAvatarProps["size"]>, string> = {
  xs: "w-4 h-4",
  sm: "w-[18px] h-[18px]",
  md: "w-5 h-5",
  lg: "w-6 h-6",
};

/**
 * Avatar Padrão Oficial V4 — DevEssent Platform
 *
 * - Regra definitiva (04_PALETA_AVATAR_MOVIMENTO.png):
 *   Quando não houver foto customizada, exibe silhueta de pessoa branca sobre
 *   círculo neutro escuro/lilás (#302447 Dark / #504368 Light).
 * - NUNCA exibe iniciais textuais ("HA", "CD", "U", etc.).
 */
export function UserAvatar({
  avatarUrl,
  name,
  size = "sm",
  className = "",
}: UserAvatarProps) {
  const [imgFailed, setImgFailed] = React.useState(false);

  React.useEffect(() => {
    setImgFailed(false);
  }, [avatarUrl]);

  const showImage = Boolean(avatarUrl && avatarUrl.trim().length > 0 && !imgFailed);

  return (
    <span
      data-user-avatar="true"
      data-avatar-variant={showImage ? "image" : "silhouette"}
      aria-hidden={name ? undefined : "true"}
      aria-label={name ? `Avatar de ${name}` : undefined}
      className={[
        "relative inline-flex items-center justify-center rounded-full overflow-hidden shrink-0 select-none",
        "border border-[#DAD0E8] dark:border-white/15",
        "bg-[radial-gradient(circle_at_30%_25%,#63547F_0%,#473B5E_70%,#3A2F4F_100%)]",
        "dark:bg-[radial-gradient(circle_at_30%_25%,#3E2F5C_0%,#291E40_70%,#1E1531_100%)]",
        "shadow-[inset_0_1px_1px_rgba(255,255,255,0.18)]",
        SIZE_CLASSES[size],
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {showImage ? (
        <img
          src={avatarUrl!}
          alt={name || "Foto do usuário"}
          onError={() => setImgFailed(true)}
          className="h-full w-full object-cover"
          decoding="async"
        />
      ) : (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-hidden="true"
          className={`${ICON_CLASSES[size]} text-white`}
        >
          <circle cx="12" cy="8.5" r="3.6" fill="currentColor" />
          <path
            d="M5.4 19.2C5.4 15.85 8.35 13.7 12 13.7C15.65 13.7 18.6 15.85 18.6 19.2C18.6 19.65 18.25 20 17.8 20H6.2C5.75 20 5.4 19.65 5.4 19.2Z"
            fill="currentColor"
          />
        </svg>
      )}
    </span>
  );
}
