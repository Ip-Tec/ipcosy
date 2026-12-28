import { token } from "@/lib/oauth";

export const dynamic = "force-dynamic";

export const POST = (req: Request) => token(req);
