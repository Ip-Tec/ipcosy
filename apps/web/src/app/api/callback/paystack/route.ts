import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@ipcosy/db";
import { premiumPriceKobo } from "@/lib/payments";
import { metadataUserId, paidEnough } from "@/lib/payment-checks";

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const reference = searchParams.get("reference");

  if (!reference) {
    return NextResponse.redirect(new URL("/settings?error=no_reference", req.url));
  }

  try {
    if (!process.env.PAYSTACK_SECRET_KEY) {
      console.error("CRITICAL: PAYSTACK_SECRET_KEY is missing in callback!");
      return NextResponse.redirect(new URL("/settings?error=callback_failed", req.url));
    }

    const verifyRes = await fetch(
      `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
      { headers: { Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY}` } },
    );
    const verifyData = await verifyRes.json();

    if (verifyData.status && verifyData.data?.status === "success") {
      const expected = await premiumPriceKobo();
      if (!paidEnough(verifyData.data.amount, verifyData.data.currency, expected)) {
        console.warn(`Paystack payment ${reference} was below the Premium price or in another currency; not upgrading.`);
        return NextResponse.redirect(new URL("/settings?status=processed", req.url));
      }

      let userId = metadataUserId(verifyData.data.metadata);
      if (!userId && typeof verifyData.data.customer?.email === "string") {
        const userByEmail = await prisma.user.findUnique({ where: { email: verifyData.data.customer.email } });
        if (userByEmail) userId = userByEmail.id;
      }

      if (userId) {
        await prisma.user.update({ where: { id: userId }, data: { isPremium: true } });
        console.log(`CALLBACK ACTIVATION: User ${userId} upgraded.`);
      } else {
        console.warn("Callback Warning: Could not identify user to upgrade.");
      }

      return NextResponse.redirect(new URL("/settings?status=success", req.url));
    }

    return NextResponse.redirect(new URL("/settings?status=processed", req.url));
  } catch (error) {
    console.error("Paystack callback error:", error);
    return NextResponse.redirect(new URL("/settings?error=callback_failed", req.url));
  }
}
