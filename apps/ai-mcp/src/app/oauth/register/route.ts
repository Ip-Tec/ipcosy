import { register } from "@/lib/oauth";

export const dynamic = "force-dynamic";

export const POST = (req: Request) => register(req);
