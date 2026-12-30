import { createUploadthing, type FileRouter } from "uploadthing/next";
import { UploadThingError } from "uploadthing/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@ipcosy/db";

const f = createUploadthing();

// Only signed-in users or browsers with an anonymous session may upload, and never banned users.
async function uploader(req: Request) {
  const session = await getServerSession(authOptions);
  if (session?.user?.id) {
    const user = await prisma.user.findUnique({ where: { id: session.user.id }, select: { isBanned: true } });
    if (!user || user.isBanned) throw new UploadThingError("Forbidden");
    return { uploadedBy: session.user.id };
  }
  const cookie = req.headers.get("cookie") || "";
  const fingerprint = cookie.split(";").map((c) => c.trim()).find((c) => c.startsWith("ipcosy-fingerprint="))?.slice("ipcosy-fingerprint=".length);
  if (!fingerprint || !/^[a-zA-Z0-9_-]{8,128}$/.test(fingerprint)) throw new UploadThingError("Please refresh to start your anonymous session");
  const guest = await prisma.user.findUnique({ where: { fingerprint }, select: { isBanned: true } });
  if (guest?.isBanned) throw new UploadThingError("Forbidden");
  return { uploadedBy: "anonymous" };
}

export const ourFileRouter = {
  imageUploader: f({ image: { maxFileSize: "4MB" } })
    .middleware(({ req }) => uploader(req))
    .onUploadComplete(async ({ metadata }) => {
      return { uploadedBy: metadata.uploadedBy === "anonymous" ? "anonymous" : "user" };
    }),
  fileUploader: f({
    pdf: { maxFileSize: "16MB" },
    blob: { maxFileSize: "16MB" },
  })
    .middleware(({ req }) => uploader(req))
    .onUploadComplete(async () => {}),
} satisfies FileRouter;

export type OurFileRouter = typeof ourFileRouter;
