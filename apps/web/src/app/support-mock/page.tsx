import { notFound } from "next/navigation";
import { Suspense } from "react";
import { MockSupport } from "./mock";

// Preview builds only: the Support page with made-up questions.
export const dynamic = "force-dynamic";
export default function Page() {
  if (process.env.VERCEL_ENV === "production") notFound();
  return (
    <Suspense fallback={null}>
      <MockSupport />
    </Suspense>
  );
}
