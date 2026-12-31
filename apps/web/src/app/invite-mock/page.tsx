import { notFound } from "next/navigation";
import { MockInvite } from "./mock";

// Preview builds only: the invite page with a made-up group.
export const dynamic = "force-dynamic";
export default function Page() {
  if (process.env.VERCEL_ENV === "production") notFound();
  return <MockInvite />;
}
