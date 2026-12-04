import { NextRequest } from "next/server";
import { handleRetailPaymentWebhookPost } from "@/modules/retail/payments/webhook-route-handler";

export async function POST(
  request: NextRequest,
  context: {
    params: Promise<{ provider: string; connectionPublicId: string }>;
  }
) {
  const { provider, connectionPublicId } = await context.params;
  return handleRetailPaymentWebhookPost(request, {
    provider,
    connectionPublicId,
  });
}
