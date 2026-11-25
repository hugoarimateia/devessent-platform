import * as React from "react";
import Link from "next/link";
import {
  Plus,
  ExternalLink,
  UserPlus,
  Settings,
  Building2,
} from "lucide-react";
import { RoleBadge } from "@/components/ui/role-badge";
import { StatusBadge } from "@/components/ui/status-badge";
import type { MembershipRole } from "@/types/database.types";

interface DashboardBannerProps {
  tenantName: string;
  tenantSlug: string;
  monogram: string;
  segmentTag: string;
  role: "platform_admin" | MembershipRole;
  userFirstName: string;
  brandFillColor: string;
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
 * Cabeçalho Executivo do Painel Interno — Redesign Definitivo V4 (Refs 06 & 07).
 * - Saudação editorial limpa ("Olá, <Nome>.") + traço lilás institucional +
 *   identificação real da empresa ativa, badges RBAC/status e ações contextuais reais.
 */
export function DashboardBanner({
  tenantName,
  tenantSlug,
  monogram,
  segmentTag,
  role,
  userFirstName,
  brandFillColor,
  retailActive,
  storeSlug,
  canManageProducts,
  canManageTeam,
}: DashboardBannerProps) {
  return (
    <section
      aria-label="Resumo executivo do estabelecimento"
      className="space-y-4 pt-1"
    >
      {/* Linha 1: Saudação Editorial (Ref 06/07) + Ações Reais */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-5">
        <div className="space-y-2.5 min-w-0">
          <div className="space-y-1">
            <p className="font-display text-[1.85rem] sm:text-[2.35rem] font-bold tracking-[-0.035em] text-foreground leading-[1.06]">
              Olá, {userFirstName}.
            </p>
            <p className="text-sm text-foreground-muted leading-relaxed">
              Acompanhe o desempenho da sua empresa no DevEssent Platform.
            </p>
          </div>
          <span
            aria-hidden="true"
            className="block h-[3.5px] w-10 rounded-full bg-accent"
          />
        </div>

        {/* Ações Contextuais Reais (condicionais à permissão e módulos ativos) */}
        <div className="flex items-center flex-wrap gap-2.5 shrink-0">
          {retailActive && canManageProducts && (
            <Link
              href="/dashboard/retail/produtos/novo"
              prefetch={false}
              className="inline-flex items-center gap-2 min-h-[40px] px-4 rounded-xl bg-accent text-accent-foreground hover:opacity-95 text-xs sm:text-[13px] font-semibold shadow-sm transition-opacity"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>Novo Produto</span>
            </Link>
          )}

          {retailActive && storeSlug && (
            <a
              href={`/loja/${storeSlug}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 min-h-[40px] px-3.5 rounded-xl border border-surface-border bg-surface hover:bg-surface-muted text-xs sm:text-[13px] font-semibold text-foreground transition-colors"
            >
              <ExternalLink className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
              <span>Ver Vitrine</span>
            </a>
          )}

          {canManageTeam && (
            <Link
              href="/dashboard/membros"
              prefetch={false}
              className="inline-flex items-center gap-2 min-h-[40px] px-3.5 rounded-xl border border-surface-border bg-surface hover:bg-surface-muted text-xs sm:text-[13px] font-semibold text-foreground transition-colors"
            >
              <UserPlus className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
              <span>Gerenciar Equipe</span>
            </Link>
          )}

          {!retailActive && canManageTeam && (
            <Link
              href="/dashboard/configuracoes"
              prefetch={false}
              className="inline-flex items-center gap-2 min-h-[40px] px-3.5 rounded-xl border border-surface-border bg-surface hover:bg-surface-muted text-xs sm:text-[13px] font-semibold text-foreground transition-colors"
            >
              <Settings className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
              <span>Ajustes da Unidade</span>
            </Link>
          )}
        </div>
      </div>

      {/* Linha 2: Faixa limpa de contexto do estabelecimento ativo (preserva heading + slug + RBAC) */}
      <div className="rounded-2xl border border-surface-border bg-surface/90 backdrop-blur-md px-4 py-3.5 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-[var(--shadow-card)]">
        <div className="flex items-center gap-3 min-w-0">
          <div
            className="w-10 h-10 rounded-xl flex items-center justify-center font-mono text-xs font-bold text-white shrink-0 shadow-xs"
            style={{ backgroundColor: brandFillColor }}
          >
            {monogram || <Building2 className="w-4 h-4" />}
          </div>
          <div className="min-w-0">
            <div className="flex items-baseline flex-wrap gap-x-2 gap-y-0.5">
              <h1 className="font-display text-base sm:text-lg font-bold tracking-[-0.02em] text-foreground truncate">
                {tenantName}
              </h1>
              <span className="font-mono text-[11px] text-foreground-muted">
                /{tenantSlug}
              </span>
            </div>
            <p className="text-xs text-foreground-muted truncate">
              {segmentTag} · Operação Multiempresa
            </p>
          </div>
        </div>

        <div className="flex items-center flex-wrap gap-2 shrink-0">
          <StatusBadge status="active" label="Estabelecimento Ativo" />
          <RoleBadge role={role} showPrefix />
        </div>
      </div>
    </section>
  );
}
