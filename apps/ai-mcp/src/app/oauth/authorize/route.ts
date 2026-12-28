import { authorizeForm, authorizeSubmit } from "@/lib/oauth";

export const dynamic = "force-dynamic";

export const GET = (req: Request) => authorizeForm(req);
export const POST = (req: Request) => authorizeSubmit(req);
