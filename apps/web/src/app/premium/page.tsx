import type { Metadata } from "next";
import { Suspense } from "react";
import { PremiumView } from "@/components/premium/premium-view";

export const metadata: Metadata = {
  title: "IP~Cosy Premium",
  description: "Bigger groups, bigger files and a username you can change. One payment.",
};

export default function PremiumPage() {
  return (
    <Suspense fallback={<div className="h-[100dvh] bg-background" />}>
      <PremiumView />
    </Suspense>
  );
}
