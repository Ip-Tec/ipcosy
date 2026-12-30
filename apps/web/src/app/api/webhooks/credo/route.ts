import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@ipcosy/db";
import { premiumPriceKobo } from "@/lib/payments";
import { paidEnough, validHmacSha512 } from "@/lib/payment-checks";

export async function POST(req: NextRequest) {
  try {
    const body = await req.text();

    const webhookToken = process.env.CREDO_WEBHOOK_TOKEN;
    if (!webhookToken) {
      console.error("CRITICAL: CREDO_WEBHOOK_TOKEN is missing; refusing webhooks until it is set.");
      return NextResponse.json({ error: "Not configured" }, { status: 503 });
    }

    // Credo signature verification (HMAC-SHA512 using the Webhook Token), constant-time.
    if (!validHmacSha512(body, req.headers.get("x-signature"), webhookToken)) {
      console.error("Credo Webhook: Missing or invalid signature.");
      return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
    }

    const payload = JSON.parse(body);
    console.log(`CREDO EVENT: ${payload.event}`);

    if (payload.event === "transaction.successful" || payload.event === "charge.success") {
      const data = payload.data || {};
      const expected = await premiumPriceKobo();
      if (!paidEnough(data.transAmount ?? data.amount, data.currencyCode ?? data.currency, expected)) {
        console.warn(`Credo payment ${data.reference ?? ""} was below the Premium price or in another currency; not upgrading.`);
        return NextResponse.json({ status: 200, message: "Webhook processed" });
      }

      let userId = typeof data.metadata?.userId === "string" ? data.metadata.userId : undefined;
      if (!userId && typeof data.email === "string") {
        const user = await prisma.user.findUnique({ where: { email: data.email } });
        if (user) userId = user.id;
      }

      if (userId) {
        await prisma.user.update({ where: { id: userId }, data: { isPremium: true } });
        console.log(`DATABASE UPDATED: User ${userId} is now Premium.`);
      } else {
        console.error("CRITICAL: Could not identify user for successful Credo payment.");
      }
    }

    return NextResponse.json({ status: 200, message: "Webhook processed" });
  } catch (error: any) {
    console.error("Credo Webhook Error:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
