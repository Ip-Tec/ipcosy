import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@ipcosy/db';
import { premiumPriceKobo } from '@/lib/payments';
import { paidEnough } from '@/lib/payment-checks';

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const reference = searchParams.get('reference');

    if (!reference || !/^[A-Za-z0-9_-]{4,100}$/.test(reference)) {
      return NextResponse.json({ error: 'Reference required' }, { status: 400 });
    }

    const CREDO_SECRET_KEY = process.env.CREDO_SECRET_KEY;
    if (!CREDO_SECRET_KEY) {
      throw new Error('CREDO_SECRET_KEY is not configured');
    }

    const res = await fetch(`https://api.credocentral.com/transaction/verify/${encodeURIComponent(reference)}`, {
      method: 'GET',
      headers: {
        'Authorization': CREDO_SECRET_KEY,
      },
    });

    const result = await res.json().catch(() => ({}));
    if (!res.ok || !result?.data) {
      console.error('Credo verify failed', res.status, result?.message);
      return NextResponse.json({ error: 'Verification failed' }, { status: 502 });
    }

    const data = result.data;
    const succeeded = data.status === 0 || data.status === '0'; // Credo status 0 is success
    // Premium only when the full price was paid, in naira.
    const expected = await premiumPriceKobo();
    const paidAmount = data.transAmount ?? data.amount;
    const isPaid = succeeded && paidEnough(paidAmount, data.currencyCode ?? data.currency, expected);

    if (succeeded && !isPaid) {
      console.warn(`Credo payment ${data.reference} was below the Premium price or in another currency.`);
    }

    if (isPaid) {
      const userId = data.metadata?.userId;
      if (typeof userId === 'string' && userId) {
        try {
          await prisma.user.update({ where: { id: userId }, data: { isPremium: true } });
        } catch (dbErr) {
          console.error('Failed to upgrade user premium status', dbErr);
        }
      }
    }

    return NextResponse.json({ paid: isPaid, reference: data.reference });
  } catch (error: any) {
    console.error('Payment Verify Error:', error);
    return NextResponse.json({ error: 'Verification failed' }, { status: 500 });
  }
}
