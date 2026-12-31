import { notFound } from "next/navigation";
import { MockMe } from "./mock";

// Preview builds only: Me page with made-up data, for layout checks.
export const dynamic = "force-dynamic";
export default function Page() {
  if (process.env.VERCEL_ENV === "production") notFound();
  return <MockMe />;
}
