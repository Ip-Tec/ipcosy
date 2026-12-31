import { notFound } from "next/navigation";
import { Suspense } from "react";
import { MockAdmin } from "./mock";

// Preview builds only: the admin panel with made-up data.
export const dynamic = "force-dynamic";
export default function Page() {
  if (process.env.VERCEL_ENV === "production") notFound();
  return (
    <Suspense fallback={null}>
      <MockAdmin />
    </Suspense>
  );
}
