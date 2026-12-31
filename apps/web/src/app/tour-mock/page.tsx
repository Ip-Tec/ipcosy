import { notFound } from "next/navigation";
import { Suspense } from "react";
import { MockTour } from "./mock";

// Preview builds only: the first-run tour and the guide, with a made-up signed-in person.
export const dynamic = "force-dynamic";
export default function Page() {
  if (process.env.VERCEL_ENV === "production") notFound();
  return (
    <Suspense fallback={null}>
      <MockTour />
    </Suspense>
  );
}
