import { ValidationError } from "@/core/errors/app-error";

export interface PaymentProviderCapabilities {
  hostedCheckoutFallback: boolean;
  pixTransparent: boolean;
  creditCardTransparent: boolean;
  clientSideTokenization: boolean;
  installments: boolean;
  maxInstallments: number;
  oauthMerchantConnect: boolean;
  manualCredentials: boolean;
  oauthTokenRefresh: boolean;
  paymentQuery: boolean;
  cancelPending: boolean;
  fullRefund: boolean;
  partialRefund: boolean;
  webhooks: boolean;
  reconciliation: boolean;
  chargebackNotifications: boolean;
  reconciliationFeeDetails: boolean;
  settlementDateReporting: boolean;
  threeDSecure: boolean;
  explicitExpiration: boolean;
  sandboxApi: boolean;
  directCloudflareFetch: boolean;
}

export type BooleanPaymentCapabilityFlag = {
  [K in keyof PaymentProviderCapabilities]: PaymentProviderCapabilities[K] extends boolean
    ? K
    : never;
}[keyof PaymentProviderCapabilities];

export interface ProviderCapabilityProfile {
  /** Capacidades teoricas suportadas pela API oficial do provedor (documentacao externa). */
  theoretical: PaymentProviderCapabilities;
  /** Capacidades efetivamente implementadas e homologaveis nesta fase da DevEssent. */
  implemented: PaymentProviderCapabilities;
}

export const ALL_FALSE_CAPABILITIES: PaymentProviderCapabilities = Object.freeze({
  hostedCheckoutFallback: false,
  pixTransparent: false,
  creditCardTransparent: false,
  clientSideTokenization: false,
  installments: false,
  maxInstallments: 1,
  oauthMerchantConnect: false,
  manualCredentials: false,
  oauthTokenRefresh: false,
  paymentQuery: false,
  cancelPending: false,
  fullRefund: false,
  partialRefund: false,
  webhooks: false,
  reconciliation: false,
  chargebackNotifications: false,
  reconciliationFeeDetails: false,
  settlementDateReporting: false,
  threeDSecure: false,
  explicitExpiration: false,
  sandboxApi: false,
  directCloudflareFetch: false,
});

export const MERCADO_PAGO_CAPABILITY_PROFILE: ProviderCapabilityProfile = {
  theoretical: Object.freeze({
    hostedCheckoutFallback: true,
    pixTransparent: true,
    creditCardTransparent: true,
    clientSideTokenization: true,
    installments: true,
    maxInstallments: 12,
    oauthMerchantConnect: true,
    manualCredentials: true,
    oauthTokenRefresh: true,
    paymentQuery: true,
    cancelPending: true,
    fullRefund: true,
    partialRefund: true,
    webhooks: true,
    reconciliation: true,
    chargebackNotifications: true,
    reconciliationFeeDetails: true,
    settlementDateReporting: true,
    threeDSecure: true,
    explicitExpiration: true,
    sandboxApi: true,
    directCloudflareFetch: true,
  }),
  implemented: Object.freeze({
    hostedCheckoutFallback: true,
    pixTransparent: false,
    creditCardTransparent: false,
    clientSideTokenization: false,
    installments: false,
    maxInstallments: 1,
    oauthMerchantConnect: false,
    manualCredentials: true,
    oauthTokenRefresh: false,
    paymentQuery: true,
    cancelPending: true,
    fullRefund: true,
    partialRefund: true,
    webhooks: true,
    reconciliation: true,
    chargebackNotifications: true,
    reconciliationFeeDetails: false,
    settlementDateReporting: false,
    threeDSecure: false,
    explicitExpiration: true,
    sandboxApi: true,
    directCloudflareFetch: true,
  }),
};

export const XAMPP_SANDBOX_CAPABILITY_PROFILE: ProviderCapabilityProfile = {
  theoretical: Object.freeze({
    hostedCheckoutFallback: true,
    pixTransparent: false,
    creditCardTransparent: false,
    clientSideTokenization: false,
    installments: false,
    maxInstallments: 1,
    oauthMerchantConnect: false,
    manualCredentials: true,
    oauthTokenRefresh: false,
    paymentQuery: true,
    cancelPending: true,
    fullRefund: true,
    partialRefund: true,
    webhooks: true,
    reconciliation: true,
    chargebackNotifications: false,
    reconciliationFeeDetails: false,
    settlementDateReporting: false,
    threeDSecure: false,
    explicitExpiration: true,
    sandboxApi: true,
    directCloudflareFetch: false,
  }),
  implemented: Object.freeze({
    hostedCheckoutFallback: true,
    pixTransparent: false,
    creditCardTransparent: false,
    clientSideTokenization: false,
    installments: false,
    maxInstallments: 1,
    oauthMerchantConnect: false,
    manualCredentials: true,
    oauthTokenRefresh: false,
    paymentQuery: true,
    cancelPending: true,
    fullRefund: true,
    partialRefund: true,
    webhooks: true,
    reconciliation: true,
    chargebackNotifications: false,
    reconciliationFeeDetails: false,
    settlementDateReporting: false,
    threeDSecure: false,
    explicitExpiration: true,
    sandboxApi: true,
    directCloudflareFetch: false,
  }),
};

export const FUTURE_PROVIDER_CAPABILITY_PROFILES: Record<
  "pagarme" | "efi_card" | "asaas_pix" | "stripe",
  ProviderCapabilityProfile
> = {
  pagarme: {
    theoretical: Object.freeze({
      hostedCheckoutFallback: true,
      pixTransparent: true,
      creditCardTransparent: true,
      clientSideTokenization: true,
      installments: true,
      maxInstallments: 21,
      oauthMerchantConnect: false,
      manualCredentials: true,
      oauthTokenRefresh: false,
      paymentQuery: true,
      cancelPending: true,
      fullRefund: true,
      partialRefund: true,
      webhooks: true,
      reconciliation: true,
      chargebackNotifications: true,
      reconciliationFeeDetails: true,
      settlementDateReporting: true,
      threeDSecure: true,
      explicitExpiration: true,
      sandboxApi: true,
      directCloudflareFetch: true,
    }),
    implemented: ALL_FALSE_CAPABILITIES,
  },
  efi_card: {
    theoretical: Object.freeze({
      hostedCheckoutFallback: false,
      pixTransparent: false,
      creditCardTransparent: true,
      clientSideTokenization: true,
      installments: true,
      maxInstallments: 12,
      oauthMerchantConnect: false,
      manualCredentials: true,
      oauthTokenRefresh: false,
      paymentQuery: true,
      cancelPending: true,
      fullRefund: true,
      partialRefund: false,
      webhooks: true,
      reconciliation: true,
      chargebackNotifications: true,
      reconciliationFeeDetails: false,
      settlementDateReporting: false,
      threeDSecure: true,
      explicitExpiration: false,
      sandboxApi: true,
      directCloudflareFetch: true,
    }),
    implemented: ALL_FALSE_CAPABILITIES,
  },
  asaas_pix: {
    theoretical: Object.freeze({
      hostedCheckoutFallback: true,
      pixTransparent: true,
      creditCardTransparent: false,
      clientSideTokenization: false,
      installments: false,
      maxInstallments: 1,
      oauthMerchantConnect: false,
      manualCredentials: true,
      oauthTokenRefresh: false,
      paymentQuery: true,
      cancelPending: true,
      fullRefund: true,
      partialRefund: true,
      webhooks: true,
      reconciliation: true,
      chargebackNotifications: true,
      reconciliationFeeDetails: true,
      settlementDateReporting: true,
      threeDSecure: false,
      explicitExpiration: true,
      sandboxApi: true,
      directCloudflareFetch: true,
    }),
    implemented: ALL_FALSE_CAPABILITIES,
  },
  stripe: {
    theoretical: Object.freeze({
      hostedCheckoutFallback: true,
      pixTransparent: true,
      creditCardTransparent: true,
      clientSideTokenization: true,
      installments: false,
      maxInstallments: 1,
      oauthMerchantConnect: true,
      manualCredentials: true,
      oauthTokenRefresh: true,
      paymentQuery: true,
      cancelPending: true,
      fullRefund: true,
      partialRefund: true,
      webhooks: true,
      reconciliation: true,
      chargebackNotifications: true,
      reconciliationFeeDetails: true,
      settlementDateReporting: true,
      threeDSecure: true,
      explicitExpiration: true,
      sandboxApi: true,
      directCloudflareFetch: true,
    }),
    implemented: ALL_FALSE_CAPABILITIES,
  },
};

export interface EffectiveConnectionStateInput {
  status: string;
  archivedAt?: string | null;
  capabilitiesSnapshot?: Partial<PaymentProviderCapabilities> | null;
}

const BOOLEAN_CAPABILITY_FLAGS: readonly BooleanPaymentCapabilityFlag[] = [
  "hostedCheckoutFallback",
  "pixTransparent",
  "creditCardTransparent",
  "clientSideTokenization",
  "installments",
  "oauthMerchantConnect",
  "manualCredentials",
  "oauthTokenRefresh",
  "paymentQuery",
  "cancelPending",
  "fullRefund",
  "partialRefund",
  "webhooks",
  "reconciliation",
  "chargebackNotifications",
  "reconciliationFeeDetails",
  "settlementDateReporting",
  "threeDSecure",
  "explicitExpiration",
  "sandboxApi",
  "directCloudflareFetch",
];

/**
 * Calcula as capacidades efetivas de uma conexao comercial.
 * Nunca habilita uma flag que nao esteja efetivamente implementada no adapter,
 * mesmo que um snapshot persistido no banco tente forcar `true`.
 */
export function computeEffectiveConnectionCapabilities(
  implemented: PaymentProviderCapabilities,
  connectionState: EffectiveConnectionStateInput
): PaymentProviderCapabilities {
  if (
    connectionState.status !== "connected" ||
    Boolean(connectionState.archivedAt)
  ) {
    return { ...ALL_FALSE_CAPABILITIES };
  }

  const snapshot = connectionState.capabilitiesSnapshot ?? undefined;
  const effective: PaymentProviderCapabilities = { ...implemented };

  for (const flag of BOOLEAN_CAPABILITY_FLAGS) {
    const implEnabled = Boolean(implemented[flag]);
    const snapshotOverride = snapshot?.[flag];
    effective[flag] = implEnabled && snapshotOverride !== false;
  }

  if (!effective.installments || !implemented.installments) {
    effective.maxInstallments = 1;
  } else {
    const snapshotMax =
      typeof snapshot?.maxInstallments === "number" &&
      Number.isInteger(snapshot.maxInstallments) &&
      snapshot.maxInstallments >= 1
        ? snapshot.maxInstallments
        : implemented.maxInstallments;
    effective.maxInstallments = Math.max(
      1,
      Math.min(implemented.maxInstallments, snapshotMax)
    );
  }

  return effective;
}

export function isMethodSupportedByCapabilities(
  method: "pix" | "credit_card" | "hosted_checkout",
  capabilities: PaymentProviderCapabilities
): boolean {
  if (method === "pix") return capabilities.pixTransparent;
  if (method === "credit_card") return capabilities.creditCardTransparent;
  if (method === "hosted_checkout") return capabilities.hostedCheckoutFallback;
  return false;
}

export function assertCapabilityEnabled(
  capabilities: PaymentProviderCapabilities,
  flag: BooleanPaymentCapabilityFlag,
  contextLabel?: string
): void {
  if (!capabilities[flag]) {
    throw new ValidationError(
      `CAPABILITY_UNAVAILABLE: A capacidade '${flag}' nao esta disponivel ou habilitada${contextLabel ? ` (${contextLabel})` : ""}.`
    );
  }
}

export const PAYMENT_PROVIDER_DISPLAY_NAMES: Record<string, string> = {
  mercado_pago: "Mercado Pago Checkout Pro",
  xampp_sandbox: "XAMPP Sandbox Local",
  pagarme: "Pagar.me API v5",
  efi_card: "Efí Bank (Cartão)",
  asaas_pix: "Asaas (Pix Opcional)",
  stripe: "Stripe Brasil",
};

export function getPaymentProviderDisplayName(providerId: string): string {
  return PAYMENT_PROVIDER_DISPLAY_NAMES[providerId] ?? providerId;
}

export function getImplementedCapabilitiesByProvider(
  providerId: string
): PaymentProviderCapabilities {
  if (providerId === "mercado_pago") {
    return MERCADO_PAGO_CAPABILITY_PROFILE.implemented;
  }
  if (providerId === "xampp_sandbox") {
    return XAMPP_SANDBOX_CAPABILITY_PROFILE.implemented;
  }
  return ALL_FALSE_CAPABILITIES;
}

