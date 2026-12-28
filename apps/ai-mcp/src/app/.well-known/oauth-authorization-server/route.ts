import { serverMetadata } from "@/lib/oauth";

export const dynamic = "force-dynamic";

export const GET = () => serverMetadata();
