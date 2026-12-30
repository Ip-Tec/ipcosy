import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma } from '@ipcosy/db';
import { premiumPriceKobo } from '@/lib/payments';
import { sameOriginUrl } from '@/lib/payment-checks';

export async function POST(req: NextRequest) {
  try {
    if (req.headers.get('origin') !== req.nextUrl.origin) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    const session = await getServerSession(authOptions);
    if (!session || !session.user?.id) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const user = await prisma.user.findUnique({ where: { id: session.user.id }, select: { email: true, isBanned: true } });
    if (!user?.email || user.isBanned) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const body = await req.json().catch(() => ({}));

    const CREDO_SECRET_KEY = process.env.CREDO_SECRET_KEY;
    if (!CREDO_SECRET_KEY) {
      throw new Error('CREDO_SECRET_KEY is not configured');
    }

    // The price comes from the admin setting, never from the browser.
    const amount = await premiumPriceKobo();
    const base = process.env.NEXT_PUBLIC_BASE_URL || req.nextUrl.origin;
    const callbackUrl = sameOriginUrl(body?.callbackUrl, base, '/profile');

    const res = await fetch('https://api.credocentral.com/transaction/initialize', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': CREDO_SECRET_KEY,
      },
      body: JSON.stringify({
        amount, // kobo
        currency: 'NGN',
        email: user.email,
        callbackUrl,
        metadata: {
          userId: session.user.id,
          product: 'ipcosy'
        }
      }),
    });

    const result = await res.json().catch(() => ({}));
    if (!res.ok || !result?.data?.authorizationUrl) {
      console.error('Credo init failed', res.status, result?.message);
      return NextResponse.json({ error: 'Payment initialization failed' }, { status: 502 });
    }

    return NextResponse.json({
      authorization_url: result.data.authorizationUrl,
      reference: result.data.reference
    });
  } catch (error: any) {
    console.error('Payment Init Error:', error);
    return NextResponse.json({ error: 'Payment initialization failed' }, { status: 500 });
  }
}
