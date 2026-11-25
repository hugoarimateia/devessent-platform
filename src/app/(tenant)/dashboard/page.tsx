import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { isXamppTestMode } from "@/lib/environment/backend-mode";
import {
  buildSpeculativeRlsTenantContext,
  getActiveTenantHintUuid,
  resolveWorkspaceSession,
} from "@/lib/workspace/workspace-context";
import { AuditService, type AuditLogViewItem } from "@/core/audit";
import {
  MembershipService,
  InvitationService,
  type TenantMemberItem,
  type TenantInvitationItem,
} from "@/core/tenants";
import { hasPermission } from "@/core/permissions/policies/role-matrix";
import { RetailProductService } from "@/modules/retail/services/retail-product-service";
import { RetailOrderService } from "@/modules/retail/services/retail-order-service";
import { RetailPermissionService } from "@/modules/retail/permissions/retail-permissions";
import type {
  RetailDashboardSummary,
  RetailOrderStats,
} from "@/modules/retail/types/retail.types";
import { RoleBadge } from "@/components/ui/role-badge";
import { UserAvatar } from "@/components/ui/user-avatar";
import { DataTable } from "@/components/ui/data-table";
import { QuickTenantSwitcher } from "@/components/dashboard/quick-tenant-switcher";
import { DashboardBanner } from "@/components/dashboard/dashboard-banner";
import { KpiCard } from "@/components/dashboard/kpi-card";
import {
  CategoryDistributionChart,
  CatalogStatusDonutChart,
} from "@/components/dashboard/dashboard-charts";
import { resolveTenantBrand, ROLE_DISPLAY_MAP } from "@/lib/theme/tenant-brand";
import {
  Users,
  Settings,
  ArrowRight,
  ArrowUpRight,
  ShieldAlert,
  Globe,
  Mail,
  RefreshCw,
  Package,
  Store,
  AlertTriangle,
  CheckCircle2,
  FileEdit,
  Plus,
  ExternalLink,
  Activity,
  ChevronRight,
  Shield,
  SlidersHorizontal,
  UserPlus,
  ClipboardList,
} from "lucide-react";

export const metadata: Metadata = {
  title: "Área de Trabalho | DevEssent Platform",
  description: "Painel operacional do estabelecimento.",
};

function getAuditCategoryIcon(category: AuditLogViewItem["actionCategory"]) {
  switch (category) {
    case "comercial":
      return <Package className="w-4 h-4 text-[var(--de-accent)]" aria-hidden="true" />;
    case "equipe":
      return <Users className="w-4 h-4 text-sky-500" aria-hidden="true" />;
    case "convites":
      return <Mail className="w-4 h-4 text-[var(--de-warning)]" aria-hidden="true" />;
    case "configuracao":
      return <Settings className="w-4 h-4 text-[var(--de-positive)]" aria-hidden="true" />;
    default:
      return <Activity className="w-4 h-4 text-[var(--de-text-muted)]" aria-hidden="true" />;
  }
}

export default async function DashboardPage() {
  const supabase = await createClient();
  const hintTenantId =
    process.env.NODE_ENV === "production" || !isXamppTestMode()
      ? await getActiveTenantHintUuid()
      : null;
  const speculativeCtx = hintTenantId
    ? buildSpeculativeRlsTenantContext(hintTenantId)
    : null;

  const [
    workspace,
    prefetchedMembers,
    prefetchedInvitations,
    prefetchedSummary,
    prefetchedOrderStats,
    prefetchedAudits,
  ] = await Promise.all([
    resolveWorkspaceSession(),
    speculativeCtx
      ? MembershipService.listMembers(supabase, speculativeCtx).catch(() => null)
      : Promise.resolve(null),
    speculativeCtx
      ? InvitationService.listInvitations(supabase, speculativeCtx).catch(() => null)
      : Promise.resolve(null),
    hintTenantId
      ? RetailProductService.getDashboardSummary(supabase, hintTenantId).catch(
          () => null
        )
      : Promise.resolve(null),
    speculativeCtx
      ? RetailOrderService.getOrderStats(supabase, speculativeCtx).catch(() => null)
      : Promise.resolve(null),
    speculativeCtx
      ? AuditService.listTenantAuditLogs(
          supabase,
          "",
          speculativeCtx.tenantId,
          { period: "all", page: 1, pageSize: 5 },
          speculativeCtx
        ).catch(() => null)
      : Promise.resolve(null),
  ]);

  if (!workspace.sessionUser) {
    redirect("/login");
  }

  if (workspace.isSuspended) {
    return null;
  }

  const {
    sessionUser,
    userTenants,
    selectedTenant,
    activeContext,
    activeTenantSettings: tenantSettings,
    activeRetailStore: retailStore,
  } = workspace;

  let members: TenantMemberItem[] = [];
  let invitations: TenantInvitationItem[] = [];
  let recentAudits: AuditLogViewItem[] = [];
  let retailSummary: RetailDashboardSummary | null = null;
  let orderStats: RetailOrderStats | null = null;

  if (activeContext) {
    const canManageInvitations =
      activeContext.role === "owner" ||
      activeContext.role === "manager" ||
      activeContext.role === "platform_admin";
    const canViewAudit = hasPermission(activeContext.role, "view_tenant_audit_logs");
    const canFetchOrders = RetailPermissionService.hasPermission(
      activeContext.role,
      "view_retail_orders"
    );
    const retailActiveNow = Boolean(retailStore?.isActive);
    const hintMatched = Boolean(
      hintTenantId && activeContext.tenantId === hintTenantId
    );
    const canReusePrefetchedAudits =
      hintMatched &&
      canViewAudit &&
      prefetchedAudits !== null &&
      (activeContext.role === "owner" || activeContext.role === "platform_admin");

    const [membersRes, invitationsRes, auditsRes, summaryRes, orderStatsRes] =
      await Promise.all([
        hintMatched && prefetchedMembers !== null
          ? Promise.resolve(prefetchedMembers)
          : MembershipService.listMembers(supabase, activeContext).catch(() => []),
        canManageInvitations
          ? hintMatched && prefetchedInvitations !== null
            ? Promise.resolve(prefetchedInvitations)
            : InvitationService.listInvitations(supabase, activeContext).catch(
                () => []
              )
          : Promise.resolve([]),
        canViewAudit
          ? canReusePrefetchedAudits
            ? Promise.resolve(prefetchedAudits!)
            : AuditService.listTenantAuditLogs(
                supabase,
                sessionUser.id,
                activeContext.tenantId,
                { period: "all", page: 1, pageSize: 5 },
                activeContext
              ).catch(() => ({
                items: [] as AuditLogViewItem[],
                totalCount: 0,
                page: 1,
                pageSize: 5,
              }))
          : Promise.resolve({
              items: [] as AuditLogViewItem[],
              totalCount: 0,
              page: 1,
              pageSize: 5,
            }),
        retailActiveNow
          ? hintMatched && prefetchedSummary !== null
            ? Promise.resolve(prefetchedSummary)
            : RetailProductService.getDashboardSummary(
                supabase,
                activeContext.tenantId
              ).catch(() => null)
          : Promise.resolve(null),
        retailActiveNow && canFetchOrders
          ? hintMatched && prefetchedOrderStats !== null
            ? Promise.resolve(prefetchedOrderStats)
            : RetailOrderService.getOrderStats(supabase, activeContext).catch(
                () => null
              )
          : Promise.resolve(null),
      ]);

    members = membersRes;
    invitations = invitationsRes;
    recentAudits = auditsRes.items;
    retailSummary = summaryRes;
    orderStats = orderStatsRes;
  }

  const brand = resolveTenantBrand({
    slug: activeContext?.slug || selectedTenant?.slug,
    name: activeContext?.tenantName || selectedTenant?.name,
    displayName: tenantSettings?.display_name || selectedTenant?.displayName,
    segmentLabel: tenantSettings?.segment_label || selectedTenant?.segmentLabel,
    primaryColor: tenantSettings?.primary_color || selectedTenant?.primaryColor,
    monogram: tenantSettings?.monogram || selectedTenant?.monogram,
    brandDescription:
      tenantSettings?.brand_description || selectedTenant?.brandDescription,
  });

  const effectiveRole = activeContext?.role || selectedTenant?.role || "staff";
  const roleInfo = ROLE_DISPLAY_MAP[effectiveRole] || ROLE_DISPLAY_MAP.staff;
  const canManageTeam =
    effectiveRole === "owner" ||
    effectiveRole === "manager" ||
    effectiveRole === "platform_admin";
  const canViewAudit = hasPermission(effectiveRole, "view_tenant_audit_logs");
  const canManageProducts = RetailPermissionService.hasPermission(
    effectiveRole,
    "manage_products"
  );
  const canViewOrders = RetailPermissionService.hasPermission(
    effectiveRole,
    "view_retail_orders"
  );

  const ownersCount = members.filter((m) => m.role === "owner").length;
  const managersCount = members.filter((m) => m.role === "manager").length;
  const staffCount = members.filter((m) => m.role === "staff").length;

  const userFirstName =
    sessionUser.fullName.replace(/\s*\([^)]*\)\s*/g, "").trim().split(" ")[0] ||
    sessionUser.fullName;

  const retailActive = Boolean(retailStore?.isActive);
  const stats = retailSummary?.stats || {
    totalProducts: 0,
    publishedProducts: 0,
    draftProducts: 0,
    archivedProducts: 0,
    outOfStockProducts: 0,
    totalCategories: 0,
  };
  const lowStockProducts = retailSummary?.lowStockProducts || 0;
  const totalStockUnits = retailSummary?.totalStockUnits || 0;
  const categoryDistribution = retailSummary?.categoryDistribution || [];

  // Pendências operacionais estritamente reais
  const attentionItems: Array<{
    key: string;
    label: string;
    count: number;
    href: string;
    tone: "warning" | "danger" | "info";
    icon: React.ReactNode;
  }> = [];

  if (retailActive && canViewOrders && orderStats && orderStats.requestedOrders > 0) {
    attentionItems.push({
      key: "requested-orders",
      label: "Pedidos aguardando confirmação",
      count: orderStats.requestedOrders,
      href: "/dashboard/retail/pedidos?status=requested",
      tone: "warning",
      icon: <ClipboardList className="w-4 h-4" aria-hidden="true" />,
    });
  }
  if (canManageTeam && invitations.length > 0) {
    attentionItems.push({
      key: "invitations",
      label: "Convites aguardando aceitação",
      count: invitations.length,
      href: "/dashboard/membros",
      tone: "info",
      icon: <Mail className="w-4 h-4" aria-hidden="true" />,
    });
  }
  if (retailActive && canManageProducts && stats.draftProducts > 0) {
    attentionItems.push({
      key: "drafts",
      label: "Produtos em rascunho",
      count: stats.draftProducts,
      href: "/dashboard/retail/produtos?status=draft",
      tone: "warning",
      icon: <FileEdit className="w-4 h-4" aria-hidden="true" />,
    });
  }
  if (
    retailActive &&
    retailStore?.inventoryMode === "track_quantity" &&
    stats.outOfStockProducts > 0
  ) {
    attentionItems.push({
      key: "out-of-stock",
      label: "Produtos sem estoque",
      count: stats.outOfStockProducts,
      href: "/dashboard/retail/produtos",
      tone: "danger",
      icon: <AlertTriangle className="w-4 h-4" aria-hidden="true" />,
    });
  }
  if (
    retailActive &&
    retailStore?.inventoryMode === "track_quantity" &&
    lowStockProducts > 0
  ) {
    attentionItems.push({
      key: "low-stock",
      label: "Estoque baixo (≤ 5 un)",
      count: lowStockProducts,
      href: "/dashboard/retail/produtos",
      tone: "warning",
      icon: <Package className="w-4 h-4" aria-hidden="true" />,
    });
  }

  // Ações rápidas reais e condicionais às permissões (ícones 26px conforme 10_DETALHE_ACOES.png)
  const quickActions: Array<{
    key: string;
    label: string;
    href: string;
    external?: boolean;
    icon: React.ReactNode;
  }> = [];

  if (retailActive && canViewOrders) {
    quickActions.push({
      key: "orders",
      label: "Pedidos",
      href: "/dashboard/retail/pedidos",
      icon: <ClipboardList className="w-[26px] h-[26px] text-[var(--de-accent)]" strokeWidth={1.75} aria-hidden="true" />,
    });
  }
  if (retailActive && canManageProducts) {
    quickActions.push({
      key: "new-product",
      label: "Novo Produto",
      href: "/dashboard/retail/produtos/novo",
      icon: <Plus className="w-[26px] h-[26px] text-[var(--de-accent)]" strokeWidth={1.75} aria-hidden="true" />,
    });
  }
  if (retailActive) {
    quickActions.push({
      key: "catalog",
      label: "Catálogo Retail",
      href: "/dashboard/retail/produtos",
      icon: <Package className="w-[26px] h-[26px] text-[var(--de-accent)]" strokeWidth={1.75} aria-hidden="true" />,
    });
  }
  if (retailActive && retailStore?.slug) {
    quickActions.push({
      key: "storefront",
      label: "Ver Vitrine",
      href: `/loja/${retailStore.slug}`,
      external: true,
      icon: <ExternalLink className="w-[26px] h-[26px] text-[var(--de-accent)]" strokeWidth={1.75} aria-hidden="true" />,
    });
  }
  if (canManageTeam && quickActions.length < 4) {
    quickActions.push({
      key: "team",
      label: "Convidar Equipe",
      href: "/dashboard/membros",
      icon: <UserPlus className="w-[26px] h-[26px] text-[var(--de-accent)]" strokeWidth={1.75} aria-hidden="true" />,
    });
  }
  if (!retailActive && quickActions.length < 4) {
    quickActions.push({
      key: "retail-panel",
      label: "Painel Retail",
      href: "/dashboard/retail",
      icon: <Store className="w-[26px] h-[26px] text-[var(--de-accent)]" strokeWidth={1.75} aria-hidden="true" />,
    });
  }
  if (canViewAudit && quickActions.length < 4) {
    quickActions.push({
      key: "activities",
      label: "Atividades",
      href: "/dashboard/atividades",
      icon: <Activity className="w-[26px] h-[26px] text-[var(--de-accent)]" strokeWidth={1.75} aria-hidden="true" />,
    });
  }
  if (canManageTeam && quickActions.length < 4) {
    quickActions.push({
      key: "settings",
      label: "Configurações",
      href: "/dashboard/configuracoes",
      icon: <SlidersHorizontal className="w-[26px] h-[26px] text-[var(--de-accent)]" strokeWidth={1.75} aria-hidden="true" />,
    });
  }

  return (
    <>
      {/* CENÁRIO 1: Estabelecimento Ativo e Operacional — 4 Níveis Aprovados */}
      {activeContext && (
        <div className="de-dashboard">
          {/* NÍVEL 1 — Saudação + Subtítulo (sem barra extra bloqueando os KPIs) */}
          <DashboardBanner
            tenantName={activeContext.tenantName}
            tenantSlug={activeContext.slug}
            monogram={brand.monogram}
            segmentTag={brand.segmentTag}
            role={activeContext.role}
            userFirstName={userFirstName}
            brandFillColor={brand.fillLight}
            retailActive={retailActive}
            storeSlug={retailStore?.slug}
            publishedProductsCount={stats.publishedProducts}
            totalProductsCount={stats.totalProducts}
            membersCount={members.length}
            tenantsCount={userTenants.length}
            canManageProducts={canManageProducts}
            canManageTeam={canManageTeam}
          />

          {/* NÍVEL 2 — 4 KPIs Reais com Títulos Completos (0 truncamento) */}
          <section
            aria-label="Indicadores operacionais da unidade"
            className="de-kpi-grid"
          >
            {retailActive ? (
              <KpiCard
                highlighted
                title="Produtos Publicados"
                value={stats.publishedProducts}
                icon={<Package className="w-6 h-6" strokeWidth={1.8} />}
                badge={{
                  label: `${stats.totalProducts} no catálogo`,
                  tone: "accent",
                }}
                tooltip="Quantidade real de produtos publicados na vitrine pública."
                href="/dashboard/retail/produtos?status=published"
              />
            ) : (
              <KpiCard
                highlighted
                title="Integrantes Ativos"
                value={members.length}
                icon={<Users className="w-6 h-6" strokeWidth={1.8} />}
                badge={{
                  label: `${ownersCount + managersCount} gestão`,
                  tone: "accent",
                }}
                tooltip="Total de usuários credenciados com vínculo ativo nesta empresa."
                href="/dashboard/membros"
              />
            )}

            {retailActive ? (
              <KpiCard
                title="Integrantes Ativos"
                value={members.length}
                icon={<Users className="w-6 h-6" strokeWidth={1.8} />}
                badge={{
                  label: `${ownersCount + managersCount} gestão · ${staffCount} equipe`,
                  tone: "neutral",
                }}
                tooltip="Membros vinculados à unidade respeitando controle RBAC."
                href="/dashboard/membros"
              />
            ) : (
              <KpiCard
                title="Módulo Retail"
                value="Inativo"
                icon={<Store className="w-6 h-6" strokeWidth={1.8} />}
                badge={{ label: "Catálogo", tone: "neutral" }}
                href="/dashboard/retail"
              />
            )}

            {retailActive && canViewOrders && orderStats ? (
              <KpiCard
                title="Pedidos Recebidos"
                value={orderStats.totalOrders}
                icon={<ClipboardList className="w-6 h-6" strokeWidth={1.8} />}
                badge={
                  orderStats.requestedOrders > 0
                    ? {
                        label: `${orderStats.requestedOrders} pendente(s)`,
                        tone: "warning",
                      }
                    : { label: "Em dia", tone: "success" }
                }
                tooltip="Solicitações e pedidos reais registrados na loja."
                href="/dashboard/retail/pedidos"
              />
            ) : canManageTeam ? (
              <KpiCard
                title="Convites Abertos"
                value={invitations.length}
                icon={<Mail className="w-6 h-6" strokeWidth={1.8} />}
                badge={
                  invitations.length > 0
                    ? { label: "Pendentes", tone: "warning" }
                    : { label: "Em dia", tone: "success" }
                }
                tooltip="Convites corporativos emitidos que ainda não foram aceitos."
                href="/dashboard/membros"
              />
            ) : (
              <KpiCard
                title="Categorias Ativas"
                value={retailActive ? categoryDistribution.length : 0}
                icon={<Store className="w-6 h-6" strokeWidth={1.8} />}
                badge={{ label: "Catálogo", tone: "neutral" }}
                href="/dashboard/retail/categorias"
              />
            )}

            {retailActive ? (
              <KpiCard
                title="Estoque Consolidado"
                value={
                  retailStore?.inventoryMode === "track_quantity"
                    ? totalStockUnits
                    : "Livre"
                }
                unit={
                  retailStore?.inventoryMode === "track_quantity" ? "un" : undefined
                }
                icon={<Package className="w-6 h-6" strokeWidth={1.8} />}
                badge={
                  retailStore?.inventoryMode === "track_quantity"
                    ? stats.outOfStockProducts > 0
                      ? {
                          label: `${stats.outOfStockProducts} zerado(s)`,
                          tone: "danger",
                        }
                      : { label: "Regular", tone: "success" }
                    : { label: "Sem trava", tone: "neutral" }
                }
                tooltip="Soma real das unidades em estoque nas variantes desta loja."
                href="/dashboard/retail/produtos"
              />
            ) : (
              <KpiCard
                title="Sua Alçada"
                value={roleInfo.shortLabel}
                icon={<Shield className="w-6 h-6" strokeWidth={1.8} />}
                badge={{
                  label: `${userTenants.length} ${
                    userTenants.length === 1 ? "unidade" : "unidades"
                  }`,
                  tone: "accent",
                }}
              />
            )}
          </section>

          {/* NÍVEL 3 — 2 Gráficos Largos (~56% / ~44%, sem 3ª coluna exprimida) */}
          <div className="de-chart-grid">
            <CategoryDistributionChart
              items={categoryDistribution}
              totalProducts={stats.totalProducts}
              retailActive={retailActive}
            />

            {retailActive ? (
              <CatalogStatusDonutChart
                title="Status do Catálogo"
                subtitle="Composição real dos produtos cadastrados"
                centerLabel="produtos"
                href="/dashboard/retail/produtos"
                slices={[
                  {
                    label: "Publicados",
                    count: stats.publishedProducts,
                    color: "#B78BFF",
                  },
                  {
                    label: "Rascunhos",
                    count: stats.draftProducts,
                    color: "#E2C9FF",
                  },
                  {
                    label: "Arquivados",
                    count: stats.archivedProducts,
                    color: "#6941AA",
                  },
                ]}
              />
            ) : (
              <CatalogStatusDonutChart
                title="Composição da Equipe"
                subtitle="Distribuição de papéis no estabelecimento"
                centerLabel="membros"
                href="/dashboard/membros"
                slices={[
                  {
                    label: "Proprietários",
                    count: ownersCount,
                    color: "#B78BFF",
                  },
                  {
                    label: "Gestores",
                    count: managersCount,
                    color: "#E2C9FF",
                  },
                  {
                    label: "Equipe",
                    count: staffCount,
                    color: "#6941AA",
                  },
                ]}
              />
            )}
          </div>

          {/* NÍVEL 4 — Faixa Horizontal Ações Rápidas em Largura Total (10_DETALHE_ACOES.png) */}
          {quickActions.length > 0 && (
            <section
              aria-label="Ações rápidas"
              className="de-card de-quick-actions-grid p-5 sm:p-6"
            >
              <div>
                <h2 className="de-section-title text-[var(--de-text)]">
                  Ações rápidas
                </h2>
                <p className="mt-1.5 text-[13.5px] leading-relaxed text-[var(--de-text-muted)]">
                  Acesse as principais operações da sua empresa.
                </p>
              </div>

              <div className="de-quick-actions-tiles">
                {quickActions.slice(0, 4).map((action) => {
                  const tileClass =
                    "group min-h-[88px] rounded-[14px] border border-[var(--de-border)] bg-[var(--de-surface-raised)]/85 hover:bg-[var(--de-surface-hover)] hover:border-[var(--de-accent)]/50 px-3.5 py-4 flex flex-col items-center justify-center gap-2.5 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--de-focus)]";

                  return action.external ? (
                    <a
                      key={action.key}
                      href={action.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={tileClass}
                    >
                      <span className="transition-transform duration-150 group-hover:-translate-y-0.5">
                        {action.icon}
                      </span>
                      <span className="text-[13.5px] font-medium text-[var(--de-text)] leading-tight">
                        {action.label}
                      </span>
                    </a>
                  ) : (
                    <Link
                      key={action.key}
                      href={action.href}
                      prefetch={false}
                      className={tileClass}
                    >
                      <span className="transition-transform duration-150 group-hover:-translate-y-0.5">
                        {action.icon}
                      </span>
                      <span className="text-[13.5px] font-medium text-[var(--de-text)] leading-tight">
                        {action.label}
                      </span>
                    </Link>
                  );
                })}
              </div>
            </section>
          )}

          {/* NÍVEL 5 — Módulos Operacionais Reais Abaixo da Composição Principal */}
          <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] gap-5 items-start pt-1">
            {/* Coluna Esquerda: Tabela de Equipe + Alternador Multiempresa */}
            <div className="space-y-5 min-w-0">
              <section
                aria-label="Integrantes da unidade"
                className="de-card overflow-hidden"
              >
                <div className="px-6 py-4 border-b border-[var(--de-border)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2.5">
                      <h2 className="de-section-title text-[var(--de-text)]">
                        {canManageTeam
                          ? "Equipe do Estabelecimento"
                          : "Diretório da Equipe"}
                      </h2>
                      <span className="font-mono text-xs font-semibold px-2 py-0.5 rounded-full bg-[var(--de-surface-raised)] border border-[var(--de-border)] text-[var(--de-text)] tabular-nums">
                        {members.length}
                      </span>
                    </div>
                    <p className="text-[13px] text-[var(--de-text-muted)] mt-0.5">
                      {canManageTeam
                        ? "Profissionais credenciados com acesso ativo às rotinas operacionais."
                        : "Integrantes e lideranças responsáveis por esta unidade."}
                    </p>
                  </div>

                  <Link
                    href="/dashboard/membros"
                    prefetch={false}
                    className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--de-accent)] hover:underline self-start sm:self-auto"
                  >
                    <span>
                      {canManageTeam ? "Convidar ou gerenciar" : "Ver relação completa"}
                    </span>
                    <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </Link>
                </div>

                <DataTable
                  embedded
                  ariaLabel="Integrantes ativos do estabelecimento"
                >
                  <thead>
                    <tr className="border-b border-[var(--de-border)] text-[var(--de-text-muted)] text-[11px] uppercase tracking-[0.08em]">
                      <th className="py-3 px-6 font-semibold">Integrante</th>
                      <th className="py-3 px-4 font-semibold">Papel</th>
                      <th className="py-3 px-4 font-semibold">Escopo</th>
                      <th className="py-3 px-6 font-semibold text-right">Ingresso</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--de-border)] text-[13px]">
                    {members.slice(0, 6).map((member) => {
                      const isSelf = member.userId === sessionUser.id;

                      return (
                        <tr key={member.id}>
                          <td data-label="Integrante" className="py-3.5 px-6">
                            <div className="flex items-center gap-2.5">
                              <UserAvatar name={member.fullName} size="xs" />
                              <div className="min-w-0">
                                <span className="font-medium text-[var(--de-text)]">
                                  {member.fullName}
                                </span>
                                {isSelf && (
                                  <span className="ml-2 px-2 py-0.5 rounded-full text-[10.5px] font-medium bg-[var(--de-info-bg)] text-[var(--de-info)]">
                                    você
                                  </span>
                                )}
                              </div>
                            </div>
                          </td>
                          <td data-label="Papel" className="py-3.5 px-4">
                            <RoleBadge role={member.role} />
                          </td>
                          <td
                            data-label="Escopo"
                            className="py-3.5 px-4 text-[var(--de-text-muted)]"
                          >
                            {member.role === "owner"
                              ? "Governança integral da unidade"
                              : member.role === "manager"
                              ? "Gestão de equipe e catálogo"
                              : "Operação e consulta"}
                          </td>
                          <td
                            data-label="Ingresso"
                            className="py-3.5 px-6 text-right font-mono text-xs text-[var(--de-text-muted)] tabular-nums"
                          >
                            {new Date(member.createdAt).toLocaleDateString("pt-BR", {
                              timeZone: "America/Sao_Paulo",
                            })}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </DataTable>

                <div className="px-6 py-3 border-t border-[var(--de-border)] bg-[var(--de-surface-raised)]/45 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <span className="text-[var(--de-text-muted)]">
                    Exibindo {Math.min(members.length, 6)} de {members.length}{" "}
                    integrantes vinculados
                  </span>
                  <div className="flex items-center gap-4">
                    <Link
                      href="/dashboard/membros"
                      prefetch={false}
                      className="font-medium text-[var(--de-text)] hover:text-[var(--de-accent)] transition-colors"
                    >
                      Abrir lista de membros
                    </Link>
                    {canManageTeam && (
                      <Link
                        href="/dashboard/configuracoes"
                        prefetch={false}
                        className="font-medium text-[var(--de-text-muted)] hover:text-[var(--de-text)] transition-colors"
                      >
                        Configurações da unidade
                      </Link>
                    )}
                  </div>
                </div>
              </section>

              {userTenants.length > 1 && (
                <QuickTenantSwitcher
                  tenants={userTenants}
                  activeTenantId={activeContext.tenantId}
                />
              )}
            </div>

            {/* Coluna Direita: Painel de Atenção, Atividades & Ficha da Unidade */}
            <div className="space-y-5 min-w-0">
              <section
                aria-label="Painel de atenção operacional"
                className="de-card overflow-hidden"
              >
                <div className="px-5 py-4 border-b border-[var(--de-border)] flex items-center justify-between gap-2">
                  <h2 className="de-font-title text-[16px] font-semibold text-[var(--de-text)]">
                    Painel de Atenção
                  </h2>
                  <span
                    className={`text-[11.5px] font-medium px-2.5 py-0.5 rounded-full tabular-nums ${
                      attentionItems.length > 0
                        ? "bg-[var(--de-warning-bg)] text-[var(--de-warning)]"
                        : "bg-[var(--de-positive-bg)] text-[var(--de-positive)]"
                    }`}
                  >
                    {attentionItems.length > 0
                      ? `${attentionItems.length} pendência(s)`
                      : "Em dia"}
                  </span>
                </div>

                {attentionItems.length === 0 ? (
                  <div className="px-5 py-4 flex items-center gap-3 text-[13px] text-[var(--de-text-muted)]">
                    <CheckCircle2
                      className="w-4 h-4 text-[var(--de-positive)] shrink-0"
                      aria-hidden="true"
                    />
                    <span>Nenhuma pendência operacional identificada agora.</span>
                  </div>
                ) : (
                  <ul className="divide-y divide-[var(--de-border)]">
                    {attentionItems.map((item) => {
                      const badgeTone =
                        item.tone === "danger"
                          ? "bg-[var(--de-negative-bg)] text-[var(--de-negative)]"
                          : item.tone === "warning"
                          ? "bg-[var(--de-warning-bg)] text-[var(--de-warning)]"
                          : "bg-[var(--de-info-bg)] text-[var(--de-info)]";

                      return (
                        <li key={item.key}>
                          <Link
                            href={item.href}
                            prefetch={false}
                            className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-[var(--de-surface-raised)]/60 transition-colors"
                          >
                            <span className="flex items-center gap-2.5 min-w-0 text-[13px] font-medium text-[var(--de-text)]">
                              <span className="text-[var(--de-text-muted)] shrink-0">
                                {item.icon}
                              </span>
                              <span className="truncate">{item.label}</span>
                            </span>
                            <span className="flex items-center gap-1.5 shrink-0">
                              <span
                                className={`text-[11.5px] font-semibold px-2 py-0.5 rounded-full tabular-nums ${badgeTone}`}
                              >
                                {item.count}
                              </span>
                              <ChevronRight
                                className="w-4 h-4 text-[var(--de-text-muted)]"
                                aria-hidden="true"
                              />
                            </span>
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>

              {canViewAudit ? (
                <section
                  aria-label="Atividades recentes do estabelecimento"
                  className="de-card overflow-hidden"
                >
                  <div className="px-5 py-4 border-b border-[var(--de-border)] flex items-center justify-between gap-2">
                    <h2 className="de-font-title text-[16px] font-semibold text-[var(--de-text)]">
                      Atividades Recentes
                    </h2>
                    <Link
                      href="/dashboard/atividades"
                      prefetch={false}
                      className="inline-flex items-center gap-1 text-[12.5px] font-medium text-[var(--de-accent)] hover:underline"
                    >
                      <span>Ver histórico</span>
                      <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </Link>
                  </div>

                  {recentAudits.length === 0 ? (
                    <p className="px-5 py-4 text-[13px] text-[var(--de-text-muted)]">
                      Nenhuma atividade recente registrada nesta unidade.
                    </p>
                  ) : (
                    <ul className="divide-y divide-[var(--de-border)] text-[13px]">
                      {recentAudits.map((event) => (
                        <li key={event.id} className="px-5 py-3 flex items-start gap-3">
                          <span className="w-8 h-8 rounded-[10px] bg-[var(--de-surface-raised)] border border-[var(--de-border)] flex items-center justify-center shrink-0 mt-0.5">
                            {getAuditCategoryIcon(event.actionCategory)}
                          </span>
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-medium text-[var(--de-text)] truncate">
                                {event.actionLabel}
                              </span>
                              <span className="font-mono text-[11px] text-[var(--de-text-muted)] tabular-nums shrink-0">
                                {new Date(event.createdAt).toLocaleDateString("pt-BR", {
                                  timeZone: "America/Sao_Paulo",
                                })}
                              </span>
                            </div>
                            <p className="text-[12px] text-[var(--de-text-muted)] truncate">
                              {event.actorName ? `${event.actorName} · ` : ""}
                              {event.summary}
                            </p>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              ) : (
                <div className="de-card px-5 py-4 space-y-1.5">
                  <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--de-text-muted)]">
                    Permissões de Acesso
                  </p>
                  <p className="text-[13px] text-[var(--de-text-muted)] leading-relaxed">
                    Seu acesso atual (<strong className="text-[var(--de-text)]">{roleInfo.label}</strong>) é voltado às operações diárias. Alterações cadastrais e convites são gerenciados pelos gestores da unidade.
                  </p>
                </div>
              )}

              <section
                aria-label="Ficha técnica da unidade"
                className="de-card overflow-hidden"
              >
                <div className="px-5 py-4 border-b border-[var(--de-border)] flex items-center justify-between gap-2">
                  <h2 className="de-font-title text-[16px] font-semibold text-[var(--de-text)]">
                    Ficha da Unidade
                  </h2>
                  {canManageTeam && (
                    <Link
                      href="/dashboard/configuracoes"
                      prefetch={false}
                      className="text-[12.5px] font-medium text-[var(--de-accent)] hover:underline"
                    >
                      Editar
                    </Link>
                  )}
                </div>

                <dl className="divide-y divide-[var(--de-border)] text-[13px]">
                  <div className="px-5 py-2.5 flex items-center justify-between gap-3">
                    <dt className="text-[var(--de-text-muted)]">Nome Fantasia</dt>
                    <dd className="font-medium text-[var(--de-text)] text-right truncate">
                      {tenantSettings?.display_name || activeContext.tenantName}
                    </dd>
                  </div>
                  <div className="px-5 py-2.5 flex items-center justify-between gap-3">
                    <dt className="text-[var(--de-text-muted)]">Slug</dt>
                    <dd className="font-mono text-xs text-[var(--de-text)] text-right truncate">
                      {activeContext.slug}
                    </dd>
                  </div>
                  <div className="px-5 py-2.5 flex items-center justify-between gap-3">
                    <dt className="text-[var(--de-text-muted)] flex items-center gap-1.5">
                      <Mail className="w-3.5 h-3.5 text-[var(--de-text-muted)]" aria-hidden="true" />
                      <span>Contato</span>
                    </dt>
                    <dd className="font-mono text-xs text-[var(--de-text)] text-right truncate">
                      {tenantSettings?.contact_email || "Não informado"}
                    </dd>
                  </div>
                  <div className="px-5 py-2.5 flex items-center justify-between gap-3">
                    <dt className="text-[var(--de-text-muted)] flex items-center gap-1.5">
                      <Globe className="w-3.5 h-3.5 text-[var(--de-text-muted)]" aria-hidden="true" />
                      <span>Região</span>
                    </dt>
                    <dd className="font-medium text-[var(--de-text)] text-right truncate">
                      {tenantSettings?.locale || "pt-BR"} ·{" "}
                      {tenantSettings?.timezone?.replace("America/", "") || "Sao_Paulo"}
                    </dd>
                  </div>
                </dl>
              </section>
            </div>
          </div>
        </div>
      )}

      {/* CENÁRIO 3: Onboarding Corporativo para Usuário Sem Empresa */}
      {userTenants.length === 0 && !sessionUser.isPlatformAdmin && (
        <div className="space-y-8">
          <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-5 pb-6 border-b border-[var(--de-border)]">
            <div className="space-y-2 max-w-2xl">
              <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--de-accent)]">
                Olá, {sessionUser.fullName} · Onboarding Corporativo
              </p>
              <h1 className="de-page-title text-[var(--de-text)]">
                Nenhum Estabelecimento Vinculado
              </h1>
              <p className="text-sm text-[var(--de-text-muted)] leading-relaxed">
                Sua conta ainda não está associada a nenhuma empresa na plataforma. Solicite um convite ao proprietário ou gestor do estabelecimento para liberar os módulos operacionais.
              </p>
            </div>

            <Link
              href="/dashboard"
              className="inline-flex items-center gap-2 min-h-[40px] px-4 rounded-xl border border-[var(--de-border)] bg-[var(--de-surface)] hover:bg-[var(--de-surface-raised)] text-xs font-semibold text-[var(--de-text)] transition-colors self-start sm:self-end shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5 text-[var(--de-text-muted)]" aria-hidden="true" />
              <span>Verificar vínculos</span>
            </Link>
          </header>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-3 gap-6">
              <div className="pt-4 border-t-2 border-[var(--de-accent)] space-y-2">
                <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--de-accent)]">
                  01 · Solicitação
                </span>
                <h2 className="de-font-title text-sm font-semibold text-[var(--de-text)]">
                  Informe seu e-mail
                </h2>
                <p className="text-xs text-[var(--de-text-muted)] leading-relaxed">
                  Compartilhe seu endereço corporativo com o administrador da empresa.
                </p>
              </div>

              <div className="pt-4 border-t-2 border-[var(--de-border)] space-y-2">
                <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--de-text-muted)]">
                  02 · Convite
                </span>
                <h2 className="de-font-title text-sm font-semibold text-[var(--de-text)]">
                  Aceite o link seguro
                </h2>
                <p className="text-xs text-[var(--de-text-muted)] leading-relaxed">
                  O gestor emitirá um link único definindo seu papel na unidade.
                </p>
              </div>

              <div className="pt-4 border-t-2 border-[var(--de-border)] space-y-2">
                <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--de-text-muted)]">
                  03 · Operação
                </span>
                <h2 className="de-font-title text-sm font-semibold text-[var(--de-text)]">
                  Liberação imediata
                </h2>
                <p className="text-xs text-[var(--de-text-muted)] leading-relaxed">
                  Ao confirmar o convite, o ambiente operacional abrirá automaticamente.
                </p>
              </div>
            </div>

            <section
              aria-label="Dados da conta"
              className="lg:col-span-5 de-card overflow-hidden"
            >
              <div className="px-5 py-3.5 border-b border-[var(--de-border)]">
                <h3 className="de-font-title text-sm font-semibold text-[var(--de-text)]">
                  Dados da Sua Conta
                </h3>
              </div>
              <dl className="divide-y divide-[var(--de-border)] text-xs">
                <div className="px-5 py-3 flex items-center justify-between gap-3">
                  <dt className="text-[var(--de-text-muted)]">Titular</dt>
                  <dd className="font-semibold text-[var(--de-text)] text-right truncate">
                    {sessionUser.fullName}
                  </dd>
                </div>
                <div className="px-5 py-3 flex items-center justify-between gap-3">
                  <dt className="text-[var(--de-text-muted)]">E-mail de Acesso</dt>
                  <dd className="font-mono text-[11px] text-[var(--de-text)] text-right truncate">
                    {sessionUser.email}
                  </dd>
                </div>
                <div className="px-5 py-3 flex items-center justify-between gap-3">
                  <dt className="text-[var(--de-text-muted)]">Situação</dt>
                  <dd className="font-semibold text-[var(--de-warning)] text-right">
                    Aguardando convite
                  </dd>
                </div>
                <div className="px-5 py-3 flex items-center justify-between gap-3">
                  <dt className="text-[var(--de-text-muted)]">Empresas Vinculadas</dt>
                  <dd className="font-semibold text-[var(--de-text)] text-right">
                    Nenhum vínculo
                  </dd>
                </div>
              </dl>
            </section>
          </div>
        </div>
      )}

      {/* CENÁRIO 4: Ponte Executiva do Administrador Global */}
      {sessionUser.isPlatformAdmin && (
        <div className="space-y-6 mt-6">
          {!activeContext && (
            <header className="pb-5 border-b border-[var(--de-border)]">
              <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--de-accent)]">
                Administração Central · {sessionUser.email}
              </p>
              <h1 className="de-page-title text-[var(--de-text)] mt-1">
                Olá, {sessionUser.fullName}
              </h1>
            </header>
          )}

          <div className="de-card de-kpi-highlighted text-[var(--de-text)] p-6 sm:p-7 flex flex-col sm:flex-row sm:items-center justify-between gap-5">
            <div className="space-y-1.5 max-w-2xl">
              <div className="inline-flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.14em] text-[var(--de-accent)]">
                <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Administrador Global DevEssent</span>
              </div>
              <h2 className="de-section-title text-[var(--de-text)]">
                Console Central de Governança SaaS
              </h2>
              <p className="text-[13.5px] text-[var(--de-text-muted)] leading-relaxed">
                Supervisione empresas cadastradas, provisione novos estabelecimentos e configure a identidade visual das vitrines no módulo técnico.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <Link
                href="/admin/sites"
                prefetch={false}
                className="inline-flex items-center justify-center gap-2 min-h-[42px] px-4 rounded-xl border border-[var(--de-border)] bg-[var(--de-surface)] text-[var(--de-text)] text-xs font-semibold hover:bg-[var(--de-surface-raised)] transition-colors"
              >
                <span>Customização de Sites</span>
              </Link>
              <Link
                href="/admin"
                prefetch={false}
                className="inline-flex items-center justify-center gap-2 min-h-[42px] px-4 rounded-xl bg-[var(--de-accent)] text-[var(--de-accent-on)] text-xs font-semibold hover:opacity-95 transition-opacity"
              >
                <span>Acessar Console Global</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </Link>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
