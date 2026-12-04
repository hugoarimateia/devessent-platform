import { NextRequest, NextResponse } from "next/server";
import { AuthService } from "@/core/auth/services/auth-service";
import { AppError } from "@/core/errors/app-error";
import {
  RATE_LIMIT_POLICIES,
  RateLimitService,
} from "@/core/security/rate-limit-service";
import { TenantService } from "@/core/tenants/services/tenant-service";
import { createClient } from "@/lib/supabase/server";
import { getActiveTenantHintUuid } from "@/lib/workspace/workspace-context";
import { sanitizeInternalReturnPath } from "@/modules/retail/payments/payment-payload-guard";
import { MerchantOAuthService } from "@/modules/retail/services/merchant-oauth-service";

const SENSITIVE_OAUTH_HEADERS = {
  "Cache-Control": "private, no-store, max-age=0",
  "Referrer-Policy": "no-referrer",
} as const;

function buildSafeReturnRedirect(
  request: NextRequest,
  returnPath: string,
  status: "error",
  code: string
): NextResponse {
  const safePath = sanitizeInternalReturnPath(returnPath);
  const url = new URL(safePath, request.nextUrl.origin);
  url.searchParams.set("tab", "contas");
  url.searchParams.set("oauth_status", status);
  url.searchParams.set("oauth_code", code);
  return NextResponse.redirect(url, {
    status: 303,
    headers: SENSITIVE_OAUTH_HEADERS,
  });
}

function isSameOriginMutation(request: NextRequest): boolean {
  const originHeader = request.headers.get("origin")?.trim();
  if (!originHeader) {
    const secFetchSite = request.headers.get("sec-fetch-site")?.trim();
    return secFetchSite === "same-origin" || secFetchSite === "same-site";
  }
  try {
    return new URL(originHeader).origin === request.nextUrl.origin;
  } catch {
    return false;
  }
}

async function handleOAuthStart(
  request: NextRequest,
  input: {
    tenantHint?: string | null;
    returnTo?: string | null;
    redirectStatus: 302 | 303;
  }
): Promise<NextResponse> {
  const safeReturnPath = sanitizeInternalReturnPath(input.returnTo);
  const supabase = await createClient();
  const sessionUser = await AuthService.getSessionUser(supabase);

  if (!sessionUser) {
    const loginUrl = new URL("/login", request.nextUrl.origin);
    loginUrl.searchParams.set("next", safeReturnPath);
    return NextResponse.redirect(loginUrl, {
      status: input.redirectStatus,
      headers: SENSITIVE_OAUTH_HEADERS,
    });
  }

  try {
    await RateLimitService.consumeOrThrow(
      RATE_LIMIT_POLICIES.retailPaymentOAuthStart,
      `user:${sessionUser.id}`
    );

    const resolvedTenantHint =
      input.tenantHint?.trim() || (await getActiveTenantHintUuid());

    if (!resolvedTenantHint) {
      return buildSafeReturnRedirect(
        request,
        safeReturnPath,
        "error",
        "OAUTH_TENANT_REQUIRED"
      );
    }

    const context = await TenantService.resolveTenantContext(
      supabase,
      sessionUser.id,
      resolvedTenantHint
    );

    const { authorizeUrl } =
      await MerchantOAuthService.startMercadoPagoAuthorization({
        supabase,
        context,
        returnPath: safeReturnPath,
      });

    return NextResponse.redirect(authorizeUrl, {
      status: input.redirectStatus,
      headers: SENSITIVE_OAUTH_HEADERS,
    });
  } catch (err) {
    const code =
      err instanceof AppError
        ? err.code || "OAUTH_START_REJECTED"
        : "OAUTH_START_FAILED";
    return buildSafeReturnRedirect(request, safeReturnPath, "error", code);
  }
}

export async function GET(request: NextRequest) {
  const secFetchSite = request.headers.get("sec-fetch-site")?.trim().toLowerCase();
  if (secFetchSite === "cross-site") {
    return NextResponse.json(
      { ok: false, error: "CSRF_CROSS_SITE_BLOCKED" },
      { status: 403, headers: SENSITIVE_OAUTH_HEADERS }
    );
  }

  return handleOAuthStart(request, {
    tenantHint: request.nextUrl.searchParams.get("tenantId"),
    returnTo: request.nextUrl.searchParams.get("returnTo"),
    redirectStatus: 302,
  });
}

export async function POST(request: NextRequest) {
  if (!isSameOriginMutation(request)) {
    return NextResponse.json(
      { ok: false, error: "CSRF_ORIGIN_MISMATCH" },
      { status: 403, headers: SENSITIVE_OAUTH_HEADERS }
    );
  }

  let tenantHint: string | null = null;
  let returnTo: string | null = null;

  const contentType = request.headers.get("content-type")?.toLowerCase() ?? "";
  if (contentType.includes("application/x-www-form-urlencoded") || contentType.includes("multipart/form-data")) {
    const formData = await request.formData().catch(() => null);
    if (formData) {
      const rawTenant = formData.get("tenantId");
      const rawReturn = formData.get("returnTo");
      tenantHint = typeof rawTenant === "string" ? rawTenant : null;
      returnTo = typeof rawReturn === "string" ? rawReturn : null;
    }
  } else {
    tenantHint = request.nextUrl.searchParams.get("tenantId");
    returnTo = request.nextUrl.searchParams.get("returnTo");
  }

  return handleOAuthStart(request, {
    tenantHint,
    returnTo,
    redirectStatus: 303,
  });
}
