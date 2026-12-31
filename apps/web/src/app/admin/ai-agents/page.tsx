import { redirect } from "next/navigation";

// AI agents and threads now live on each person's own My AI page, not in the
// owner-only admin panel. Old bookmarks land there.
export default function MovedToMyAi() {
  redirect("/my-ai");
}
