import { notFound } from "next/navigation";
import { MockChats } from "./mock";

// Preview builds only: Chats with made-up data, for checking the layout without signing in.
export const dynamic = "force-dynamic";
export const viewport = { width: "device-width", initialScale: 1, interactiveWidget: "resizes-content" };
export default function Page() {
  if (process.env.VERCEL_ENV === "production") notFound();
  return <MockChats />;
}
