import * as React from "react";
import Link from "next/link";
import { Plus } from "lucide-react";
import { CompanyAvatar } from "@/components/ui/company-avatar";
import { ROLE_DISPLAY_MAP } from "@/lib/theme/tenant-brand";
import type { MembershipRole } from "@/types/database.types";

interface DashboardBannerProps {
  tenantName: string;
  tenantSlug: string;
  monogram?: string;
  logoUrl?: string | null;
  segmentTag: string;
  role: "platform_admin" | MembershipRole;
  userFirstName: string;
  brandFillColor?: string;
  retailActive: boolean;
  storeSlug?: string;
  publishedProductsCount: number;
  totalProductsCount: number;
  membersCount: number;
  tenantsCount: number;
  canManageProducts: boolean;
  canManageTeam: boolean;
}

/**
 * Cabeçalho limpo de boas-vindas fiel à referência `01_DASHBOARD_APROVADO.png` / `07_DETALHE_TOPO.png`.
 * - Mantém "Olá, <Nome>." em Sora 600 + subtítulo claro em Inter 400 sem barra redundante acima dos KPIs.
 * - Preserva contexto real da unidade ativa e CTA principal autorizado de forma discreta.
 */
export function DashboardBanner({
  tenantName,
  logoUrl,
  role,
  userFirstName,
  retailActive,
  canManageProducts,
}: DashboardBannerProps) {
  const roleLabel =
    role === "platform_admin"
      ? "Admin Global"
      : ROLE_DISPLAY_MAP[role]?.shortLabel || role;

  return (
    <header
      aria-label="Resumo executivo do estabelecimento"
      className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pt-1"
    >
      <div className="min-w-0">
        <h1 className="de-page-title text-[var(--de-text)]">
          Olá, {userFirstName}.
        </h1>
        <p className="mt-2 text-[15px] leading-relaxed text-[var(--de-text-muted)]">
          Acompanhe o desempenho da sua empresa na DevEssent Platform.
        </p>
      </div>

      <div className="flex items-center flex-wrap gap-2.5 shrink-0">
        <div
          className="inline-flex items-center gap-2 h-10 px-3 rounded-full border border-[var(--de-border)] bg-[var(--de-surface)] text-xs text-[var(--de-text-secondary)]"
          title={`${tenantName} · ${roleLabel}`}
        >
          <CompanyAvatar logoUrl={logoUrl} name={tenantName} size="xs" />
          <span className="font-medium text-[var(--de-text)] max-w-[160px] truncate">
            {tenantName}
          </span>
          <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium bg-[var(--de-positive-bg)] text-[var(--de-positive)]">
            <span className="w-1.5 h-1.5 rounded-full bg-current" aria-hidden="true" />
            Ativo
          </span>
        </div>

        {retailActive && canManageProducts && (
          <Link
            href="/dashboard/retail/produtos/novo"
            prefetch={false}
            className="inline-flex items-center gap-2 h-10 px-4 rounded-full bg-[var(--de-accent)] text-[var(--de-accent-on)] hover:opacity-95 text-[13px] font-semibold transition-opacity"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>Novo Produto</span>
          </Link>
        )}
      </div>
    </header>
  );
}
