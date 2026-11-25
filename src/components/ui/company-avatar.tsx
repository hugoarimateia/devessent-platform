"use client";
/* eslint-disable @next/next/no-img-element */

import * as React from "react";

export interface CompanyAvatarProps {
  /** URL opcional de logotipo próprio da empresa (ex.: storefront futura). Quando ausente ou inválida, exibe o ícone Business oficial. */
  logoUrl?: string | null;
  /** Nome da empresa utilizado apenas para acessibilidade (`alt` / `aria-label`). */
  name?: string;
  size?: "xs" | "sm" | "md" | "lg";
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<CompanyAvatarProps["size"]>, string> = {
  xs: "w-6 h-6",
  sm: "w-8 h-8",
  md: "w-10 h-10",
  lg: "w-12 h-12",
};

const ICON_CLASSES: Record<NonNullable<CompanyAvatarProps["size"]>, string> = {
  xs: "w-4 h-4",
  sm: "w-5 h-5",
  md: "w-6 h-6",
  lg: "w-7 h-7",
};

/**
 * Avatar / Placeholder Oficial de Identidade Empresarial V4.3 (UI-06).
 *
 * - Exibe logotipo próprio quando `logoUrl` existe e carrega corretamente.
 * - Sem logotipo próprio, renderiza o ícone vetorial branco de edifício comercial
 *   em círculo escuro lilás (`#231A36` com contorno `#8B5BC6`), substituindo todos os
 *   monogramas de iniciais ("AD", "VD", etc.) e mantendo distinção clara em relação
 *   ao `UserAvatar` (silhueta humana).
 */
export function CompanyAvatar({
  logoUrl,
  name,
  size = "sm",
  className = "",
}: CompanyAvatarProps) {
  const [imgFailed, setImgFailed] = React.useState(false);

  React.useEffect(() => {
    setImgFailed(false);
  }, [logoUrl]);

  const showImage = Boolean(logoUrl && logoUrl.trim().length > 0 && !imgFailed);

  return (
    <span
      data-company-avatar="true"
      data-company-avatar-variant={showImage ? "logo" : "business-icon"}
      aria-hidden={name ? undefined : "true"}
      aria-label={name ? `Identidade visual de ${name}` : undefined}
      className={[
        "relative inline-flex items-center justify-center rounded-full overflow-hidden shrink-0 select-none",
        "bg-[#231A36] border border-[#8B5BC6]/65",
        "shadow-[inset_0_1px_1px_rgba(255,255,255,0.14),0_4px_10px_-4px_rgba(35,26,54,0.45)]",
        SIZE_CLASSES[size],
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {showImage ? (
        <img
          src={logoUrl!}
          alt={name || "Logotipo da empresa"}
          onError={() => setImgFailed(true)}
          className="h-full w-full object-cover"
          decoding="async"
        />
      ) : (
        <svg
          viewBox="0 0 128 128"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-hidden="true"
          className={`${ICON_CLASSES[size]} text-white`}
        >
          <g
            fill="none"
            stroke="currentColor"
            strokeWidth="7"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <rect x="36" y="42" width="56" height="58" rx="6" />
            <path d="M49 42V29h30v13M53 57h4m14 0h4M53 71h4m14 0h4M57 100V84h14v16" />
          </g>
        </svg>
      )}
    </span>
  );
}
