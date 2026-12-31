import { notFound } from "next/navigation";
import { Frames } from "./frames";

export const dynamic = "force-dynamic";
export default function Page() {
  if (process.env.VERCEL_ENV === "production") notFound();
  return <Frames />;
}
