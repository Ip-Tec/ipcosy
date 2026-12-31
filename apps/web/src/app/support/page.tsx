import { Suspense } from "react";
import { SupportView } from "@/components/support/support-view";

export const dynamic = "force-dynamic";

export default function SupportPage() {
  return (
    <Suspense fallback={<div className="h-[100dvh] bg-background" />}>
      <SupportView />
    </Suspense>
  );
}
