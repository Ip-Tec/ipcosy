import NextAuth, { NextAuthOptions } from "next-auth";
import GoogleProvider from "next-auth/providers/google";
import { PrismaAdapter } from "@next-auth/prisma-adapter";
import { prisma } from "@ipcosy/db";
import { nanoid } from "nanoid";
import { cookies } from "next/headers";
import { linkAnonymousAccount } from "./link-account";
import { GUEST_COOKIE, LEGACY_FINGERPRINT_COOKIE, guestFingerprint, legacyFingerprint, readGuestKey } from "./guest-token";

export const authOptions: NextAuthOptions = {
  adapter: PrismaAdapter(prisma) as any,
  providers: [
    GoogleProvider({
      clientId: process.env.GOOGLE_CLIENT_ID!,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
    }),
  ],
  callbacks: {
    async signIn({ user, account, profile }) {
      if (!user.email) return false;

      // Grace Period: Until 2036-01-21, allow anyone to join.
      const GRACE_PERIOD_END = new Date("2036-01-21T00:00:00Z");
      const isGracePeriod = new Date() < GRACE_PERIOD_END;

      // Wrap DB call in try/catch to debug Vercel connection issues
      try {
        const existingUser = await prisma.user.findUnique({
          where: { email: user.email },
        });
        if (existingUser) {
          if (existingUser.isBanned) {
            console.log(`Blocked banned user login attempt: ${user.email}`);
            return false; // Access Denied
          }
          return true;
        }
      } catch (error) {
        console.error("Database connection failed during signIn:", error);
      }

      if (isGracePeriod) return true;

      // Check for referral code in cookies
      const cookieStore = await cookies();
      const referralCode = cookieStore.get("ipcosy-referral")?.value;

      if (!referralCode) {
        // Allow if using a valid PublicInvite (logic to be added if PublicInvite uses cookies or separate flow)
        return false; // Block signup
      }

      try {
        // Validate Referral Code
        const referrer = await prisma.user.findUnique({
          where: { referralCode },
        });

        if (referrer) {
          return true;
        }

        // Check Public Invite
        const publicInvite = await prisma.publicInvite.findUnique({
          where: { code: referralCode },
        });

        if (
          publicInvite &&
          publicInvite.isActive &&
          publicInvite.expiresAt > new Date()
        ) {
          return true;
        }
      } catch (error) {
        console.error("Error validating referral:", error);
      }

      return false;
    },
    async session({ session, user }) {
      if (session.user) {
        (session.user as any).id = user.id;
        (session.user as any).username = (user as any).username;
        (session.user as any).isPremium = (user as any).isPremium;
        (session.user as any).isAdmin = (user as any).isAdmin;
        (session.user as any).referralCode = (user as any).referralCode;
        (session.user as any).needsOnboarding = !(user as any).username;
      }
      return session;
    },
  },
  events: {
    async createUser({ user }) {
      // Don't generate username automatically - user will choose during onboarding
      const referralCode = nanoid(10);

      const cookieStore = await cookies();
      const refCode = cookieStore.get("ipcosy-referral")?.value;
      const fingerprint = legacyFingerprint(cookieStore.get(LEGACY_FINGERPRINT_COOKIE)?.value) ?? undefined;
      // The guest whose chats move into this new account is the one in the signed,
      // server-issued cookie, never a fingerprint the browser can copy.
      const guestKey = readGuestKey(cookieStore.get(GUEST_COOKIE)?.value, process.env.NEXTAUTH_SECRET || process.env.AUTH_SECRET);

      let referredById = null;
      if (refCode) {
        const referrer = await prisma.user.findUnique({
          where: { referralCode: refCode },
        });
        if (referrer) referredById = referrer.id;
      }

      await prisma.user.update({
        where: { id: user.id },
        data: {
          // username is null - user must set it via onboarding
          referralCode,
          referredById,
          registrationFingerprint: fingerprint,
        },
      });

      // Link this browser's anonymous guest, if it has one
      if (guestKey) {
        try {
          await linkAnonymousAccount(user.id, guestFingerprint(guestKey));
        } catch (error) {
          console.error("Failed to link anonymous account:", error);
          // Don't fail registration if linking fails
        }
      }
    },
  },
  pages: {
    signIn: "/",
    error: "/invite-expired", // Redirect to error page on failure (e.g. AccessDenied)
  },
};
