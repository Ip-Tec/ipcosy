import { notFound } from "next/navigation";
import { MockPublic } from "./mock";

// Preview builds only: the public message page with a made-up recipient.
export const dynamic = "force-dynamic";
export default function Page() {
  if (process.env.VERCEL_ENV === "production") notFound();
  return <MockPublic />;
}
