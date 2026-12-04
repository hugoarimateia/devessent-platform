import { NextRequest, NextResponse } from "next/server";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  RateLimitError,
  ServiceUnavailableError,
  UnauthorizedError,
  ValidationError,
} from "@/core/errors/app-error";
import {
  RATE_LIMIT_POLICIES,
  RateLimitService,
} from "@/core/security/rate-limit-service";
import {
  parseBoundedJson,
  PayloadTooLargeError,
  readBoundedRequestBody,
} from "@/modules/retail/payments/payment-payload-guard";
import { RetailPaymentService } from "@/modules/retail/services/retail-payment-service";
import type { RetailPaymentProviderName } from "@/modules/retail/types/retail.types";

const MAX_WEBHOOK_BODY_BYTES = 64 * 1024; // 64 KB
const SCOPED_CONNECTION_PUBLIC_ID_REGEX = /^conn_[a-z0-9]{16,40}$/;

const SUPPORTED_WEBHOOK_PROVIDER_ALIASES: Record<string, RetailPaymentProviderName> = {
  mercado_pago: "mercado_pago",
  mercado_pago_sandbox: "mercado_pago",
  xampp_sandbox: "xampp_sandbox",
};

const NO_STORE_HEADERS = {
  "Cache-Control": "private, no-store, max-age=0",
} as const;

export async function handleRetailPaymentWebhookPost(
  request: NextRequest,
  params: {
    provider: string;
    connectionPublicId?: string;
  }
): Promise<NextResponse> {
  const providerRaw = params.provider?.trim().toLowerCase() ?? "";
  const resolvedProvider = SUPPORTED_WEBHOOK_PROVIDER_ALIASES[providerRaw];
  if (!resolvedProvider) {
    return NextResponse.json(
      { ok: false, error: "UNSUPPORTED_PROVIDER" },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const scopedConnectionPublicId = params.connectionPublicId?.trim();
  if (
    params.connectionPublicId !== undefined &&
    (!scopedConnectionPublicId ||
      !SCOPED_CONNECTION_PUBLIC_ID_REGEX.test(scopedConnectionPublicId))
  ) {
    return NextResponse.json(
      { ok: false, error: "INVALID_CONNECTION_SCOPE" },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const clientIp =
    request.headers.get("cf-connecting-ip")?.trim() ||
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip")?.trim() ||
    "unknown";

  try {
    await RateLimitService.consumeOrThrow(
      RATE_LIMIT_POLICIES.retailPaymentWebhook,
      `${resolvedProvider}:${scopedConnectionPublicId ?? "legacy"}:${clientIp}`
    );

    const rawBody = await readBoundedRequestBody(request, MAX_WEBHOOK_BODY_BYTES);

    parseBoundedJson(rawBody, {
      maxBytes: MAX_WEBHOOK_BODY_BYTES,
      maxDepth: 8,
      maxKeys: 100,
      maxArrayLength: 50,
    });

    const headersMap: Record<string, string | undefined> = {
      "x-signature": request.headers.get("x-signature") ?? undefined,
      "x-request-id": request.headers.get("x-request-id") ?? undefined,
    };

    const queryMap: Record<string, string | undefined> = {};
    request.nextUrl.searchParams.forEach((value, key) => {
      queryMap[key] = value;
    });

    const result = await RetailPaymentService.processWebhookNotification({
      providerName: resolvedProvider,
      scopedConnectionPublicId,
      headers: headersMap,
      query: queryMap,
      rawBody,
    });

    return NextResponse.json(
      {
        ok: true,
        paymentId: result.paymentId,
        orderId: result.orderId,
        paymentStatus: result.paymentStatus,
        processingResult: result.processingResult,
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    if (err instanceof PayloadTooLargeError) {
      return NextResponse.json(
        { ok: false, error: "PAYLOAD_TOO_LARGE" },
        { status: 413, headers: NO_STORE_HEADERS }
      );
    }
    if (err instanceof RateLimitError) {
      return NextResponse.json(
        { ok: false, error: "RATE_LIMIT_EXCEEDED" },
        {
          status: 429,
          headers: {
            ...NO_STORE_HEADERS,
            "Retry-After": String(err.retryAfterSeconds),
          },
        }
      );
    }
    if (err instanceof UnauthorizedError) {
      return NextResponse.json(
        { ok: false, error: "WEBHOOK_SIGNATURE_INVALID" },
        { status: 401, headers: NO_STORE_HEADERS }
      );
    }
    if (err instanceof ForbiddenError) {
      return NextResponse.json(
        { ok: false, error: "WEBHOOK_SCOPE_FORBIDDEN" },
        { status: 403, headers: NO_STORE_HEADERS }
      );
    }
    if (err instanceof NotFoundError) {
      return NextResponse.json(
        { ok: false, error: "PAYMENT_NOT_FOUND" },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }
    if (err instanceof ConflictError) {
      return NextResponse.json(
        { ok: false, error: "AMBIGUOUS_WEBHOOK_CONNECTION" },
        { status: 409, headers: NO_STORE_HEADERS }
      );
    }
    if (err instanceof ServiceUnavailableError) {
      return NextResponse.json(
        { ok: false, error: "WEBHOOK_SERVICE_UNAVAILABLE" },
        { status: 503, headers: NO_STORE_HEADERS }
      );
    }
    if (err instanceof ValidationError) {
      return NextResponse.json(
        { ok: false, error: "INVALID_WEBHOOK_PAYLOAD" },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    return NextResponse.json(
      { ok: false, error: "WEBHOOK_PROCESSING_ERROR" },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
