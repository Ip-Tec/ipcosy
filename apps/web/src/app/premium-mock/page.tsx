import { notFound } from "next/navigation";
import { Suspense } from "react";
import { MockPremium } from "./mock";

// Preview builds only: the Premium page with made-up accounts.
export const dynamic = "force-dynamic";
export default function Page() {
  if (process.env.VERCEL_ENV === "production") notFound();
  return (
    <Suspense fallback={null}>
      <MockPremium />
    </Suspense>
  );
}
