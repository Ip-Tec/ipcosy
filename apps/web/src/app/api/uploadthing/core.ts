import { createUploadthing, type FileRouter } from "uploadthing/next";
import { UploadThingError } from "uploadthing/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@ipcosy/db";
import { findGuest, guestKeyFrom } from "@/lib/guest";

const f = createUploadthing();

// Only signed-in users or browsers with an anonymous session may upload, and never banned users.
async function uploader(req: Request) {
  const session = await getServerSession(authOptions);
  if (session?.user?.id) {
    const user = await prisma.user.findUnique({ where: { id: session.user.id }, select: { isBanned: true } });
    if (!user || user.isBanned) throw new UploadThingError("Forbidden");
    return { uploadedBy: session.user.id };
  }
  if (!guestKeyFrom(req)) throw new UploadThingError("Please refresh to start your anonymous session");
  const guest = await findGuest(req);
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
