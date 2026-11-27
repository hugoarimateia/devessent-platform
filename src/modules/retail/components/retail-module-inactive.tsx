"use client";

import * as React from "react";
import { Store, CheckCircle } from "lucide-react";
import { AlertBanner } from "@/components/ui/alert-banner";
import { Button } from "@/components/ui/button";
import { updateRetailStoreAction } from "../actions/retail-store.actions";

interface RetailModuleInactiveProps {
  tenantId: string;
  tenantName: string;
  userRole: string;
}

export function RetailModuleInactive({
  tenantId,
  tenantName,
  userRole,
}: RetailModuleInactiveProps) {
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const canManage = userRole === "owner" || userRole === "manager" || userRole === "platform_admin";

  const handleActivate = async () => {
    setLoading(true);
    setError(null);

    const formData = new FormData();
    formData.append("storeName", `Loja ${tenantName}`);
    formData.append("currency", "BRL");
    formData.append("isActive", "true");
    formData.append("inventoryMode", "track_quantity");

    const result = await updateRetailStoreAction(tenantId, null, formData);
    if (!result.success) {
      setError(result.error || "Não foi possível ativar o módulo Retail.");
      setLoading(false);
    } else {
      window.location.reload();
    }
  };

  return (
    <div className="flex flex-col items-center justify-center min-h-[460px] p-8 text-center bg-surface border border-surface-border rounded-2xl max-w-2xl mx-auto shadow-[var(--shadow-card)]">
      <div
        className="w-16 h-16 rounded-2xl flex items-center justify-center mb-6"
        style={{
          backgroundColor: "var(--t-tint, rgba(91, 70, 229, 0.08))",
          color: "var(--t-ink, var(--accent))",
        }}
      >
        <Store className="w-8 h-8" aria-hidden="true" />
      </div>

      <span className="text-[11px] font-mono uppercase tracking-[0.15em] text-foreground-muted mb-2">
        Catálogo comercial
      </span>

      <h2 className="text-2xl font-bold font-display text-foreground tracking-tight mb-3">
        Ative o catálogo da sua loja
      </h2>

      <p className="text-sm text-foreground-muted max-w-md mb-6 leading-relaxed">
        Habilite o catálogo de produtos, categorias e pedidos online para a loja de{" "}
        <strong className="text-foreground font-semibold">{tenantName}</strong>.
      </p>

      {error && (
        <AlertBanner variant="error" className="mb-6 w-full text-left">
          {error}
        </AlertBanner>
      )}

      {canManage ? (
        <div className="space-y-3">
          <Button
            type="button"
            size="md"
            onClick={handleActivate}
            isLoading={loading}
            disabled={loading}
          >
            {!loading && <CheckCircle className="w-4 h-4" aria-hidden="true" />}
            <span>{loading ? "Ativando catálogo..." : "Ativar catálogo da loja"}</span>
          </Button>
          <p className="text-xs text-foreground-muted">
            Disponível para Proprietários e Gestores do estabelecimento.
          </p>
        </div>
      ) : (
        <p className="text-xs text-foreground-muted italic">
          Entre em contato com um administrador ou proprietário da sua empresa para habilitar o módulo de catálogo.
        </p>
      )}
    </div>
  );
}

