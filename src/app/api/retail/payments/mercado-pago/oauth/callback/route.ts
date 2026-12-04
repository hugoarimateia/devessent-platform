import { NextRequest, NextResponse } from "next/server";
import { AuthService } from "@/core/auth/services/auth-service";
import { RateLimitError } from "@/core/errors/app-error";
import {
  RATE_LIMIT_POLICIES,
  RateLimitService,
} from "@/core/security/rate-limit-service";
import { createClient } from "@/lib/supabase/server";
import { getActiveTenantHintUuid } from "@/lib/workspace/workspace-context";
import { sanitizeInternalReturnPath } from "@/modules/retail/payments/payment-payload-guard";
import { MerchantOAuthService } from "@/modules/retail/services/merchant-oauth-service";

const SENSITIVE_CALLBACK_HEADERS = {
  "Cache-Control": "private, no-store, max-age=0",
  "Referrer-Policy": "no-referrer",
} as const;

function buildSafeCallbackRedirect(
  request: NextRequest,
  params: {
    returnPath: string;
    outcome: "succeeded" | "cancelled" | "error";
    code: string;
  }
): NextResponse {
  const safePath = sanitizeInternalReturnPath(params.returnPath);
  const url = new URL(safePath, request.nextUrl.origin);
  url.searchParams.set("tab", "contas");
  url.searchParams.set("oauth_status", params.outcome);
  url.searchParams.set("oauth_code", params.code);
  return NextResponse.redirect(url, {
    status: 302,
    headers: SENSITIVE_CALLBACK_HEADERS,
  });
}

export async function GET(request: NextRequest) {
  const clientIp =
    request.headers.get("cf-connecting-ip")?.trim() ||
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip")?.trim() ||
    "unknown";

  try {
    await RateLimitService.consumeOrThrow(
      RATE_LIMIT_POLICIES.retailPaymentOAuthCallback,
      `ip:${clientIp}`
    );
  } catch (err) {
    const code =
      err instanceof RateLimitError ? "RATE_LIMIT_EXCEEDED" : "OAUTH_CALLBACK_RATE_LIMITED";
    return buildSafeCallbackRedirect(request, {
      returnPath: "/dashboard/retail/pagamentos?tab=contas",
      outcome: "error",
      code,
    });
  }

  const supabase = await createClient();
  const sessionUser = await AuthService.getSessionUser(supabase);

  if (!sessionUser) {
    const loginUrl = new URL("/login", request.nextUrl.origin);
    loginUrl.searchParams.set(
      "next",
      "/dashboard/retail/pagamentos?tab=contas&oauth_status=error&oauth_code=OAUTH_SESSION_REQUIRED"
    );
    return NextResponse.redirect(loginUrl, {
      status: 302,
      headers: SENSITIVE_CALLBACK_HEADERS,
    });
  }

  const activeTenantCookieId = await getActiveTenantHintUuid();
  const sp = request.nextUrl.searchParams;

  const result = await MerchantOAuthService.handleMercadoPagoCallback({
    supabase,
    sessionUser,
    activeTenantCookieId,
    query: {
      code: sp.get("code") ?? undefined,
      state: sp.get("state") ?? undefined,
      error: sp.get("error") ?? undefined,
      error_description: sp.get("error_description") ?? undefined,
    },
  });

  return buildSafeCallbackRedirect(request, {
    returnPath: result.returnPath,
    outcome: result.outcome,
    code: result.code,
  });
}
