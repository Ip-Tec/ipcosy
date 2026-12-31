import { notFound } from "next/navigation";
import { MockSettings } from "./mock";

// Preview builds only: Settings with a made-up signed-in user, for layout checks.
export const dynamic = "force-dynamic";
export default function Page() {
  if (process.env.VERCEL_ENV === "production") notFound();
  return <MockSettings />;
}
