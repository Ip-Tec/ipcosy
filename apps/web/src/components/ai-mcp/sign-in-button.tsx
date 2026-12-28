"use client";

import { signIn } from "next-auth/react";

export function AiMcpSignInButton() {
  return (
    <button
      type="button"
      onClick={() => signIn("google", { callbackUrl: window.location.href })}
      className="w-full rounded-lg bg-primary px-4 py-3 font-semibold text-white"
    >
      Sign in with Google
    </button>
  );
}
