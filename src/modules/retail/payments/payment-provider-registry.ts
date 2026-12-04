import { ForbiddenError, ValidationError } from "@/core/errors/app-error";
import type { RetailPaymentConnectionStatus } from "../types/retail.types";
import {
  computeEffectiveConnectionCapabilities,
  FUTURE_PROVIDER_CAPABILITY_PROFILES,
  MERCADO_PAGO_CAPABILITY_PROFILE,
  XAMPP_SANDBOX_CAPABILITY_PROFILE,
  type PaymentProviderCapabilities,
  type ProviderCapabilityProfile,
} from "./payment-capabilities";
import type { RetailPaymentProvider } from "./payment-provider.interface";
import { MercadoPagoSandboxProvider } from "./providers/mercado-pago-sandbox.provider";
import { XamppSandboxPaymentProvider } from "./providers/xampp-sandbox.provider";

export type PaymentProviderCatalogId =
  | "mercado_pago"
  | "xampp_sandbox"
  | "pagarme"
  | "efi_card"
  | "asaas_pix"
  | "stripe";

export type PaymentProviderEnvironmentMode = "sandbox" | "production";

export interface RegisteredProviderMetadata {
  id: PaymentProviderCatalogId;
  displayName: string;
  operational: boolean;
  supportedEnvironments: readonly PaymentProviderEnvironmentMode[];
  plannedPhase: string;
  capabilityProfile: ProviderCapabilityProfile;
  notes: string;
}

const CATALOG_METADATA: Record<PaymentProviderCatalogId, RegisteredProviderMetadata> = {
  mercado_pago: {
    id: "mercado_pago",
    displayName: "Mercado Pago Checkout Pro",
    operational: true,
    supportedEnvironments: ["sandbox"],
    plannedPhase: "Phase 02.3 (OAuth PKCE + Checkout Pro Sandbox) · Transparente na 02.4",
    capabilityProfile: MERCADO_PAGO_CAPABILITY_PROFILE,
    notes:
      "Provedor operacional em modo Sandbox (Checkout Pro + OAuth 2.0 PKCE + refresh token). Pix e Cartão transparentes serão ativados na Phase 02.4.",
  },
  xampp_sandbox: {
    id: "xampp_sandbox",
    displayName: "XAMPP Sandbox Local",
    operational: true,
    supportedEnvironments: ["sandbox"],
    plannedPhase: "Desenvolvimento/Teste Local",
    capabilityProfile: XAMPP_SANDBOX_CAPABILITY_PROFILE,
    notes: "Adaptador deterministico exclusivo para testes locais fora de producao.",
  },
  pagarme: {
    id: "pagarme",
    displayName: "Pagar.me API v5",
    operational: false,
    supportedEnvironments: [],
    plannedPhase: "Phase 02.5",
    capabilityProfile: FUTURE_PROVIDER_CAPABILITY_PROFILES.pagarme,
    notes: "Catalogado na auditoria 02.1; integracao operacional sera construida na Phase 02.5.",
  },
  efi_card: {
    id: "efi_card",
    displayName: "Efí Bank (Cartão)",
    operational: false,
    supportedEnvironments: [],
    plannedPhase: "Futuro Opcional Pós-02.5",
    capabilityProfile: FUTURE_PROVIDER_CAPABILITY_PROFILES.efi_card,
    notes: "Catalogado apenas como metadado; nao operacional nesta fase.",
  },
  asaas_pix: {
    id: "asaas_pix",
    displayName: "Asaas (Pix Opcional)",
    operational: false,
    supportedEnvironments: [],
    plannedPhase: "Futuro Opcional Pós-02.5",
    capabilityProfile: FUTURE_PROVIDER_CAPABILITY_PROFILES.asaas_pix,
    notes: "Catalogado apenas como metadado; cartao bloqueado por escopo PCI.",
  },
  stripe: {
    id: "stripe",
    displayName: "Stripe Brasil",
    operational: false,
    supportedEnvironments: [],
    plannedPhase: "Expansão Futura",
    capabilityProfile: FUTURE_PROVIDER_CAPABILITY_PROFILES.stripe,
    notes: "Catalogado apenas como metadado; nao operacional nesta fase.",
  },
};

function isValidTestRuntime(): boolean {
  return process.env.NODE_ENV === "test" || process.env.VITEST === "true";
}

function adapterKey(providerId: string, environment: string): string {
  return `${providerId}:${environment}`;
}

export class PaymentProviderRegistry {
  private readonly operationalAdapters = new Map<string, RetailPaymentProvider>();

  constructor(options?: { includeDefaultAdapters?: boolean }) {
    if (options?.includeDefaultAdapters !== false) {
      const mp = new MercadoPagoSandboxProvider();
      this.operationalAdapters.set(adapterKey(mp.providerName, mp.environment), mp);

      const xampp = new XamppSandboxPaymentProvider();
      this.operationalAdapters.set(adapterKey(xampp.providerName, xampp.environment), xampp);
    }
  }

  public listProviders(): RegisteredProviderMetadata[] {
    return Object.values(CATALOG_METADATA);
  }

  public listOperationalProviders(
    environment: PaymentProviderEnvironmentMode = "sandbox"
  ): RegisteredProviderMetadata[] {
    if (environment === "production") {
      return [];
    }
    return Object.values(CATALOG_METADATA).filter((meta) => {
      if (!meta.operational) return false;
      if (meta.id === "xampp_sandbox" && process.env.NODE_ENV === "production") {
        return false;
      }
      return meta.supportedEnvironments.includes(environment);
    });
  }

  public getMetadata(providerId: string): RegisteredProviderMetadata | null {
    const key = (providerId || "").trim() as PaymentProviderCatalogId;
    return CATALOG_METADATA[key] ?? null;
  }

  public getDisplayName(providerId: string): string {
    return this.getMetadata(providerId)?.displayName ?? providerId;
  }

  public isOperational(
    providerId: string,
    environment: PaymentProviderEnvironmentMode = "sandbox"
  ): boolean {
    if (environment !== "sandbox") return false;
    if (providerId === "xampp_sandbox" && process.env.NODE_ENV === "production") {
      return false;
    }
    const meta = this.getMetadata(providerId);
    if (!meta || !meta.operational) return false;
    return (
      meta.supportedEnvironments.includes(environment) &&
      this.operationalAdapters.has(adapterKey(providerId, environment))
    );
  }

  /**
   * Resolve adapter operacional pelo par (providerId, environment).
   * Rejeita provedores desconhecidos, nao implementados e qualquer chamada em ambiente 'production'.
   */
  public resolve(
    providerId: string,
    environment: PaymentProviderEnvironmentMode
  ): RetailPaymentProvider {
    if (environment === "production") {
      throw new ForbiddenError(
        "FAIL-CLOSED: Execucao financeira em ambiente 'production' esta bloqueada na Phase 02.2."
      );
    }

    if (environment !== "sandbox") {
      throw new ValidationError(
        `INVALID_ENVIRONMENT: Ambiente financeiro '${environment}' invalido.`
      );
    }

    const normalizedId = (providerId || "").trim();
    const meta = this.getMetadata(normalizedId);
    if (!meta) {
      throw new ValidationError(
        `UNKNOWN_PROVIDER: Provedor financeiro '${normalizedId}' nao reconhecido no registro.`
      );
    }

    if (!meta.operational) {
      throw new ValidationError(
        `PROVIDER_NOT_IMPLEMENTED: Provedor '${meta.displayName}' (${normalizedId}) esta catalogado para ${meta.plannedPhase} e ainda nao e operacional.`
      );
    }

    if (normalizedId === "xampp_sandbox" && process.env.NODE_ENV === "production") {
      throw new ForbiddenError(
        "VIOLACAO DE AMBIENTE: Provedor xampp_sandbox proibido em build de producao/staging."
      );
    }

    const adapter = this.operationalAdapters.get(adapterKey(normalizedId, environment));
    if (!adapter) {
      throw new ValidationError(
        `PROVIDER_UNAVAILABLE: Nenhum adapter operacional registrado para '${normalizedId}' em '${environment}'.`
      );
    }

    if (adapter.providerName !== normalizedId || adapter.environment !== environment) {
      throw new ForbiddenError(
        "INTEGRITY_ERROR: Adapter resolvido diverge do provedor/ambiente solicitado."
      );
    }

    return adapter;
  }

  public resolveForConnection(connection: {
    provider: string;
    environment: string;
  }): RetailPaymentProvider {
    return this.resolve(
      connection.provider,
      connection.environment as PaymentProviderEnvironmentMode
    );
  }

  public getEffectiveCapabilitiesForConnection(connection: {
    provider: string;
    environment: string;
    status: RetailPaymentConnectionStatus;
    archivedAt?: string | null;
    capabilitiesSnapshot?: Partial<PaymentProviderCapabilities> | null;
  }): PaymentProviderCapabilities {
    if (
      connection.environment !== "sandbox" ||
      !this.isOperational(connection.provider, "sandbox")
    ) {
      return computeEffectiveConnectionCapabilities(
        FUTURE_PROVIDER_CAPABILITY_PROFILES.pagarme.implemented,
        { status: "disconnected" }
      );
    }

    const adapter = this.resolve(connection.provider, "sandbox");
    return computeEffectiveConnectionCapabilities(adapter.getCapabilities(), {
      status: connection.status,
      archivedAt: connection.archivedAt ?? null,
      capabilitiesSnapshot: connection.capabilitiesSnapshot ?? null,
    });
  }

  /**
   * Permite registrar adapters controlados EXCLUSIVAMENTE na suite de testes (Vitest/test env).
   */
  public registerTestAdapter(adapter: RetailPaymentProvider): void {
    if (!isValidTestRuntime()) {
      throw new ForbiddenError(
        "VIOLACAO DE SEGURANCA: registerTestAdapter e permitido exclusivamente em ambiente de testes."
      );
    }
    this.operationalAdapters.set(
      adapterKey(adapter.providerName, adapter.environment),
      adapter
    );
  }

  public cloneForTesting(): PaymentProviderRegistry {
    if (!isValidTestRuntime()) {
      throw new ForbiddenError(
        "VIOLACAO DE SEGURANCA: cloneForTesting e permitido exclusivamente em ambiente de testes."
      );
    }
    const copy = new PaymentProviderRegistry({ includeDefaultAdapters: false });
    for (const [key, adapter] of this.operationalAdapters.entries()) {
      copy.operationalAdapters.set(key, adapter);
    }
    return copy;
  }
}

export const paymentProviderRegistry = new PaymentProviderRegistry();
