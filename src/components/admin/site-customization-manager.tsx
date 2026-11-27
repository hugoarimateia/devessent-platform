"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  Palette,
  Layout,
  Save,
  Eye,
  ExternalLink,
  Megaphone,
  ShieldCheck,
  CreditCard,
  Lock,
} from "lucide-react";
import { AlertBanner } from "@/components/ui/alert-banner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { AdminRetailStoreOverview } from "@/modules/retail/services/retail-store-service";
import type {
  RetailPaymentConnectionSummary,
  StorefrontTemplate,
} from "@/modules/retail/types/retail.types";
import { updateStorefrontDesignAction } from "@/modules/retail/actions/retail-store.actions";
import {
  connectTenantPaymentAccountAction,
  disconnectTenantPaymentAccountAction,
} from "@/modules/retail/actions/retail-payment.actions";

interface SiteCustomizationManagerProps {
  stores: AdminRetailStoreOverview[];
  initialTenantId?: string;
  paymentConnections?: Record<string, RetailPaymentConnectionSummary>;
}

/**
 * Área Técnica Exclusiva da Equipe DevEssent (`platform_admin`).
 * Permite ajustar template, paleta, hero e estrutura da vitrine de cada empresa cliente,
 * além de pré-visualizar direções visuais sem expor esses controles ao painel operacional do cliente.
 */
export function SiteCustomizationManager({
  stores,
  initialTenantId,
  paymentConnections = {},
}: SiteCustomizationManagerProps) {
  const router = useRouter();
  const [selectedTenantId, setSelectedTenantId] = React.useState<string>(
    stores.find((s) => s.tenantId === initialTenantId)?.tenantId || stores[0]?.tenantId || ""
  );

  const selectedStore = React.useMemo(
    () => stores.find((s) => s.tenantId === selectedTenantId) || stores[0] || null,
    [stores, selectedTenantId]
  );

  const [localConnections, setLocalConnections] = React.useState<
    Record<string, RetailPaymentConnectionSummary>
  >(paymentConnections);

  React.useEffect(() => {
    setLocalConnections(paymentConnections);
  }, [paymentConnections]);

  const currentPaymentConn = selectedStore
    ? localConnections[selectedStore.tenantId]
    : undefined;

  const [sellerAccountId, setSellerAccountId] = React.useState(
    currentPaymentConn?.sellerAccountId || ""
  );
  const [sellerAccountLabel, setSellerAccountLabel] = React.useState(
    currentPaymentConn?.sellerAccountLabel || ""
  );
  const [sandboxAccessToken, setSandboxAccessToken] = React.useState("");
  const [sandboxWebhookSecret, setSandboxWebhookSecret] = React.useState("");
  const [paymentLoading, setPaymentLoading] = React.useState(false);
  const [paymentFeedback, setPaymentFeedback] = React.useState<{
    text: string;
    error?: boolean;
  } | null>(null);

  const [template, setTemplate] = React.useState<StorefrontTemplate>(
    selectedStore?.template || "editorial"
  );
  const [heroBadge, setHeroBadge] = React.useState(selectedStore?.heroBadge || "");
  const [brandHeadline, setBrandHeadline] = React.useState(selectedStore?.brandHeadline || "");
  const [brandSubheadline, setBrandSubheadline] = React.useState(
    selectedStore?.brandSubheadline || ""
  );
  const [aboutText, setAboutText] = React.useState(selectedStore?.aboutText || "");
  const [announcementBar, setAnnouncementBar] = React.useState(
    selectedStore?.announcementBar || ""
  );
  const [accentColor, setAccentColor] = React.useState(
    selectedStore?.accentColor || "#111111"
  );
  const [secondaryColor, setSecondaryColor] = React.useState(
    selectedStore?.secondaryColor || "#f4f3f0"
  );

  const [loading, setLoading] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{ text: string; error?: boolean } | null>(null);

  React.useEffect(() => {
    if (!selectedStore) return;
    setTemplate(selectedStore.template || "editorial");
    setHeroBadge(selectedStore.heroBadge || "");
    setBrandHeadline(selectedStore.brandHeadline || "");
    setBrandSubheadline(selectedStore.brandSubheadline || "");
    setAboutText(selectedStore.aboutText || "");
    setAnnouncementBar(selectedStore.announcementBar || "");
    setAccentColor(selectedStore.accentColor || "#111111");
    setSecondaryColor(selectedStore.secondaryColor || "#f4f3f0");
    setFeedback(null);
    const conn = paymentConnections[selectedStore.tenantId];
    setSellerAccountId(conn?.sellerAccountId || `MP-SANDBOX-${selectedStore.slug.toUpperCase()}`);
    setSellerAccountLabel(conn?.sellerAccountLabel || `${selectedStore.storeName} Recebimentos`);
    setPaymentFeedback(null);
  }, [selectedStore, paymentConnections]);

  if (!selectedStore) {
    return (
      <div className="rounded-2xl border border-surface-border bg-surface p-10 text-center space-y-2">
        <Palette className="w-8 h-8 mx-auto text-foreground-muted/40" aria-hidden="true" />
        <h2 className="font-display text-base font-bold text-foreground">
          Nenhuma vitrine Retail provisionada
        </h2>
        <p className="text-xs text-foreground-muted max-w-md mx-auto">
          Assim que uma empresa possuir o módulo Retail inicializado, ela aparecerá aqui para customização visual pela equipe DevEssent.
        </p>
      </div>
    );
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setFeedback(null);

    const formData = new FormData();
    formData.append("template", template);
    formData.append("heroBadge", heroBadge);
    formData.append("brandHeadline", brandHeadline);
    formData.append("brandSubheadline", brandSubheadline);
    formData.append("aboutText", aboutText);
    formData.append("announcementBar", announcementBar);
    formData.append("accentColor", accentColor);
    formData.append("secondaryColor", secondaryColor);

    const res = await updateStorefrontDesignAction(selectedStore.tenantId, null, formData);
    setLoading(false);

    if (!res.success) {
      setFeedback({ text: res.error || "Erro ao salvar arquitetura visual.", error: true });
    } else {
      setFeedback({
        text: `Arquitetura visual da loja '${selectedStore.storeName}' atualizada com sucesso.`,
      });
      router.refresh();
    }
  };

  return (
    <div className="space-y-6">
      {/* Seletor de Empresa Cliente + Links Técnicos de Preview */}
      <section className="rounded-2xl border border-surface-border bg-surface p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4 shadow-[var(--shadow-card)]">
        <div className="space-y-2 flex-1 max-w-md">
          <label
            htmlFor="admin-store-selector"
            className="block font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-accent"
          >
            Empresa Cliente Selecionada
          </label>
          <select
            id="admin-store-selector"
            value={selectedTenantId}
            onChange={(e) => setSelectedTenantId(e.target.value)}
            className="w-full px-3.5 py-2.5 rounded-xl bg-background border border-surface-border text-sm font-semibold text-foreground focus:outline-none focus:ring-2 focus:ring-accent/40"
          >
            {stores.map((s) => (
              <option key={s.tenantId} value={s.tenantId}>
                {s.tenantName} — /loja/{s.slug} ({s.template})
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <a
            href={`/loja/${selectedStore.slug}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-xl bg-foreground text-background text-xs font-semibold hover:opacity-90 transition-opacity"
          >
            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Vitrine Publicada</span>
          </a>
          <a
            href={`/loja/${selectedStore.slug}?preview_template=editorial`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-xl border border-surface-border bg-surface-muted/50 hover:bg-surface-muted text-xs font-semibold text-foreground transition-colors"
          >
            <Eye className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
            <span>Preview Editorial</span>
          </a>
          <a
            href={`/loja/${selectedStore.slug}?preview_template=experimental`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-xl border border-surface-border bg-surface-muted/50 hover:bg-surface-muted text-xs font-semibold text-foreground transition-colors"
          >
            <Eye className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
            <span>Preview Experimental</span>
          </a>
        </div>
      </section>

      {/* Formulário Técnico Restrito */}
      <section className="rounded-2xl border border-surface-border bg-surface p-6 sm:p-8 shadow-[var(--shadow-card)]">
        <div className="flex items-center justify-between gap-4 border-b border-surface-border pb-4 mb-6">
          <div className="flex items-center gap-3">
            <span className="w-10 h-10 rounded-xl bg-accent/10 text-accent flex items-center justify-center shrink-0">
              <Palette className="w-5 h-5" aria-hidden="true" />
            </span>
            <div>
              <h2 className="font-display text-lg font-bold text-foreground">
                Arquitetura Visual & Template — {selectedStore.storeName}
              </h2>
              <p className="text-xs text-foreground-muted">
                Alterações persistidas diretamente na vitrine pública do cliente selecionado
              </p>
            </div>
          </div>

          <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-accent/10 text-accent border border-accent/25 text-[11px] font-semibold">
            <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
            Exclusivo DevEssent
          </span>
        </div>

        {feedback && (
          <AlertBanner
            variant={feedback.error ? "error" : "success"}
            onDismiss={() => setFeedback(null)}
            className="mb-6"
          >
            {feedback.text}
          </AlertBanner>
        )}

        <form onSubmit={handleSubmit} className="space-y-8">
          {/* Seleção de Template */}
          <div className="space-y-4">
            <div className="flex items-center gap-2 text-sm font-bold text-foreground">
              <Layout className="w-4 h-4 text-accent" aria-hidden="true" />
              <span>Template Estrutural Contratado</span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <label
                className={`block p-5 rounded-xl border cursor-pointer transition-all ${template === "editorial"
                    ? "border-accent bg-accent/10 ring-1 ring-accent"
                    : "border-surface-border bg-background hover:border-foreground/35"
                  }`}
              >
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-bold font-display uppercase tracking-wider text-foreground">
                    Direção A — Editorial
                  </span>
                  <input
                    type="radio"
                    name="template"
                    value="editorial"
                    checked={template === "editorial"}
                    onChange={() => setTemplate("editorial")}
                    className="accent-accent"
                  />
                </div>
                <p className="text-xs text-foreground-muted leading-relaxed">
                  Tipografia editorial de alto respiro, paleta off-white e destaque para fotografia autoral.
                </p>
              </label>

              <label
                className={`block p-5 rounded-xl border cursor-pointer transition-all ${template === "experimental"
                    ? "border-accent bg-accent/10 ring-1 ring-accent"
                    : "border-surface-border bg-background hover:border-foreground/35"
                  }`}
              >
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-bold font-display uppercase tracking-wider text-foreground">
                    Direção B — Experimental
                  </span>
                  <input
                    type="radio"
                    name="template"
                    value="experimental"
                    checked={template === "experimental"}
                    onChange={() => setTemplate("experimental")}
                    className="accent-accent"
                  />
                </div>
                <p className="text-xs text-foreground-muted leading-relaxed">
                  Composição gráfica dark em alto contraste, acentos neon e layout streetwear modular.
                </p>
              </label>
            </div>
          </div>

          {/* Hero & Textos Estruturais */}
          <div className="space-y-4 pt-6 border-t border-surface-border">
            <div className="flex items-center gap-2 text-sm font-bold text-foreground">
              <Megaphone className="w-4 h-4 text-accent" aria-hidden="true" />
              <span>Hero Institucional, Paleta & Estrutura</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <Label htmlFor="admin-hero-badge">
                  Badge do Hero (Temporada / Linha)
                </Label>
                <Input
                  id="admin-hero-badge"
                  type="text"
                  value={heroBadge}
                  onChange={(e) => setHeroBadge(e.target.value)}
                  placeholder="Ex: NEW SEASON — SPRING 2026"
                />
              </div>

              <div>
                <Label htmlFor="admin-announcement-bar">
                  Barra de Anúncios do Topo
                </Label>
                <Input
                  id="admin-announcement-bar"
                  type="text"
                  value={announcementBar}
                  onChange={(e) => setAnnouncementBar(e.target.value)}
                  placeholder="Ex: FRETE GRÁTIS ACIMA DE R$ 250"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <Label htmlFor="admin-brand-headline">
                  Headline Principal (Hero)
                </Label>
                <Input
                  id="admin-brand-headline"
                  type="text"
                  value={brandHeadline}
                  onChange={(e) => setBrandHeadline(e.target.value)}
                />
              </div>

              <div>
                <Label htmlFor="admin-brand-subheadline">
                  Subtítulo / Manifesto Curto
                </Label>
                <Input
                  id="admin-brand-subheadline"
                  type="text"
                  value={brandSubheadline}
                  onChange={(e) => setBrandSubheadline(e.target.value)}
                />
              </div>
            </div>

            <div>
              <Label htmlFor="admin-about-text">
                Texto Institucional / Sobre a Marca
              </Label>
              <Textarea
                id="admin-about-text"
                rows={3}
                value={aboutText}
                onChange={(e) => setAboutText(e.target.value)}
                className="resize-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <Label htmlFor="admin-accent-color">
                  Cor de Destaque da Vitrine (#RRGGBB)
                </Label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    aria-label="Seletor visual de cor de destaque da vitrine"
                    value={/^#[0-9A-Fa-f]{6}$/.test(accentColor) ? accentColor : "#111111"}
                    onChange={(e) => setAccentColor(e.target.value)}
                    className="w-11 h-11 rounded-xl border border-surface-border p-1 bg-background cursor-pointer shrink-0"
                  />
                  <Input
                    id="admin-accent-color"
                    type="text"
                    value={accentColor}
                    onChange={(e) => setAccentColor(e.target.value)}
                    className="font-mono"
                  />
                </div>
              </div>

              <div>
                <Label htmlFor="admin-secondary-color">
                  Cor Secundária de Superfície (#RRGGBB)
                </Label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    aria-label="Seletor visual de cor secundária de superfície"
                    value={/^#[0-9A-Fa-f]{6}$/.test(secondaryColor) ? secondaryColor : "#f4f3f0"}
                    onChange={(e) => setSecondaryColor(e.target.value)}
                    className="w-11 h-11 rounded-xl border border-surface-border p-1 bg-background cursor-pointer shrink-0"
                  />
                  <Input
                    id="admin-secondary-color"
                    type="text"
                    value={secondaryColor}
                    onChange={(e) => setSecondaryColor(e.target.value)}
                    className="font-mono"
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="flex justify-end pt-4 border-t border-surface-border">
            <Button type="submit" size="md" isLoading={loading} disabled={loading}>
              {!loading && <Save className="w-4 h-4" aria-hidden="true" />}
              <span>{loading ? "Aplicando..." : "Salvar Arquitetura Visual"}</span>
            </Button>
          </div>
        </form>
      </section>

      {/* Governança Técnica do Gateway de Pagamentos do Lojista (Sandbox) */}
      <section className="rounded-2xl border border-surface-border bg-surface p-6 sm:p-8 shadow-[var(--shadow-card)] space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-surface-border pb-4">
          <div className="flex items-center gap-3">
            <span className="w-10 h-10 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <CreditCard className="w-5 h-5" aria-hidden="true" />
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-lg font-bold text-foreground">
                  Gateway de Pagamentos do Lojista — {selectedStore.storeName}
                </h2>
                <span className="px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider bg-accent/12 text-accent border border-accent/25">
                  Ambiente Sandbox
                </span>
              </div>
              <p className="text-xs text-foreground-muted">
                Vincule a conta recebedora isolada do estabelecimento. As credenciais são armazenadas de forma criptografada e protegida.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {currentPaymentConn?.status === "connected" ? (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25 text-xs font-semibold">
                <span className="w-2 h-2 rounded-full bg-emerald-500" />
                Conta Sandbox Ativa ({currentPaymentConn.sellerAccountId})
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/25 text-xs font-semibold">
                Desconectada
              </span>
            )}
          </div>
        </div>

        {paymentFeedback && (
          <AlertBanner
            variant={paymentFeedback.error ? "error" : "success"}
            onDismiss={() => setPaymentFeedback(null)}
          >
            {paymentFeedback.text}
          </AlertBanner>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <Label htmlFor="admin-seller-account-id">
              Seller Account ID (Mercado Pago Sandbox)
            </Label>
            <Input
              id="admin-seller-account-id"
              type="text"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              value={sellerAccountId}
              onChange={(e) => setSellerAccountId(e.target.value)}
              placeholder="Ex: MP-SANDBOX-VERTICE-01"
              className="font-mono"
            />
          </div>

          <div>
            <Label htmlFor="admin-seller-account-label">
              Identificação Comercial da Conta Recebedora
            </Label>
            <Input
              id="admin-seller-account-label"
              type="text"
              value={sellerAccountLabel}
              onChange={(e) => setSellerAccountLabel(e.target.value)}
              placeholder="Ex: Vértice Studio Recebimentos"
            />
          </div>

          <div>
            <Label
              htmlFor="admin-sandbox-access-token"
              className="flex items-center gap-1.5"
            >
              <Lock className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
              <span>Access Token do Vendedor (Apenas Sandbox)</span>
            </Label>
            <Input
              id="admin-sandbox-access-token"
              type="password"
              autoComplete="new-password"
              value={sandboxAccessToken}
              onChange={(e) => setSandboxAccessToken(e.target.value)}
              placeholder="Cole o Access Token Sandbox (TEST-...)"
              className="font-mono"
            />
          </div>

          <div>
            <Label
              htmlFor="admin-sandbox-webhook-secret"
              className="flex items-center gap-1.5"
            >
              <Lock className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
              <span>Webhook Signing Secret (HMAC-SHA256)</span>
            </Label>
            <Input
              id="admin-sandbox-webhook-secret"
              type="password"
              autoComplete="new-password"
              value={sandboxWebhookSecret}
              onChange={(e) => setSandboxWebhookSecret(e.target.value)}
              placeholder="Informe o segredo HMAC sandbox para webhooks"
              className="font-mono"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-3 pt-4 border-t border-surface-border">
          {currentPaymentConn?.status === "connected" && (
            <button
              type="button"
              disabled={paymentLoading}
              onClick={async () => {
                setPaymentLoading(true);
                setPaymentFeedback(null);
                const res = await disconnectTenantPaymentAccountAction(
                  selectedStore.tenantId
                );
                setPaymentLoading(false);
                if (!res.success) {
                  setPaymentFeedback({
                    text: res.error || "Falha ao desconectar conta Sandbox.",
                    error: true,
                  });
                } else {
                  setLocalConnections((prev) => ({
                    ...prev,
                    [selectedStore.tenantId]: {
                      ...(prev[selectedStore.tenantId] || {
                        id: null,
                        tenantId: selectedStore.tenantId,
                        storeId: selectedStore.id,
                        provider: "mercado_pago",
                        environment: "sandbox",
                        sellerAccountId: null,
                        sellerAccountLabel: null,
                        publicKey: null,
                        tokenExpiresAt: null,
                        connectedAt: null,
                        disconnectedAt: new Date().toISOString(),
                        lastVerifiedAt: null,
                      }),
                      status: "disconnected",
                    },
                  }));
                  setPaymentFeedback({
                    text: res.message || "Conta desconectada com sucesso.",
                  });
                  router.refresh();
                }
              }}
              className="px-4 py-2.5 rounded-xl border border-rose-500/35 bg-rose-500/10 hover:bg-rose-500/20 text-rose-700 dark:text-rose-300 text-xs font-semibold transition-colors disabled:opacity-50"
            >
              Desconectar Conta Sandbox
            </button>
          )}

          <button
            type="button"
            disabled={paymentLoading}
            onClick={async () => {
              setPaymentLoading(true);
              setPaymentFeedback(null);
              const res = await connectTenantPaymentAccountAction({
                tenantId: selectedStore.tenantId,
                sellerAccountId: sellerAccountId.trim(),
                sellerAccountLabel: sellerAccountLabel.trim(),
                accessToken: sandboxAccessToken.trim(),
                webhookSecret: sandboxWebhookSecret.trim(),
              });
              setPaymentLoading(false);
              if (!res.success) {
                setPaymentFeedback({
                  text: res.error || "Falha ao conectar conta Sandbox.",
                  error: true,
                });
              } else {
                if (res.data) {
                  setLocalConnections((prev) => ({
                    ...prev,
                    [selectedStore.tenantId]: res.data!,
                  }));
                }
                setPaymentFeedback({
                  text:
                    res.message ||
                    "Conta de recebimento Sandbox conectada com sucesso.",
                });
                router.refresh();
              }
            }}
            className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-semibold shadow-sm transition-colors disabled:opacity-50 cursor-pointer"
          >
            <ShieldCheck className="w-4 h-4" />
            <span>
              {paymentLoading
                ? "Criptografando e Salvando..."
                : "Conectar / Atualizar Conta Sandbox"}
            </span>
          </button>
        </div>
      </section>
    </div>
  );
}
