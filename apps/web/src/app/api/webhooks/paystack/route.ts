import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@ipcosy/db";
import { premiumPriceKobo } from "@/lib/payments";
import { metadataUserId, paidEnough, validHmacSha512 } from "@/lib/payment-checks";

export async function POST(req: NextRequest) {
  try {
    const body = await req.text();
    const secret = process.env.PAYSTACK_SECRET_KEY;
    if (!secret) {
      console.error("CRITICAL: PAYSTACK_SECRET_KEY is missing; refusing webhooks until it is set.");
      return NextResponse.json({ error: "Not configured" }, { status: 503 });
    }

    if (!validHmacSha512(body, req.headers.get("x-paystack-signature"), secret)) {
      console.error("Paystack Webhook: Invalid signature detected.");
      return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
    }

    const event = JSON.parse(body);
    console.log(`PAYSTACK EVENT: ${event.event}`);

    if (event.event === "charge.success") {
      const data = event.data || {};
      // Anyone can start a Paystack payment with the public key, so check the amount paid.
      const expected = await premiumPriceKobo();
      if (!paidEnough(data.amount, data.currency, expected)) {
        console.warn(`Paystack payment ${data.reference ?? ""} was below the Premium price or in another currency; not upgrading.`);
        return NextResponse.json({ success: true });
      }

      let userId = metadataUserId(data.metadata);
      if (!userId && typeof data.customer?.email === "string") {
        const userByEmail = await prisma.user.findUnique({ where: { email: data.customer.email } });
        if (userByEmail) userId = userByEmail.id;
      }

      if (userId) {
        await prisma.user.update({ where: { id: userId }, data: { isPremium: true } });
        console.log(`DATABASE UPDATED: User ${userId} set to isPremium: true`);
      } else {
        console.error("FINAL FAILURE: Could not identify user for payment.");
      }
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Paystack webhook error:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
