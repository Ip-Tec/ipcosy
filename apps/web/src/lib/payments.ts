import { prisma } from "@ipcosy/db";

/** The Premium price in kobo, from the admin setting (default ₦450). The browser never chooses it. */
export async function premiumPriceKobo(): Promise<number> {
  const config = await prisma.globalConfig.findUnique({ where: { id: "global" }, select: { premiumPrice: true } });
  const naira = config?.premiumPrice ?? 450;
  return Math.round(Number(naira) * 100);
}
