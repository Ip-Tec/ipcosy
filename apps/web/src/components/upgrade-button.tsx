"use client";

// import { usePaystackPayment } from "react-paystack";
import { toast } from "sonner";

import type { CSSProperties, ReactNode } from "react";

export default function UpgradeButton({
  user,
  premiumPrice,
  children,
  className,
  style,
  disabled,
  callbackPath = "/premium",
}: {
  user: any;
  premiumPrice: number;
  children?: ReactNode;
  className?: string;
  style?: CSSProperties;
  disabled?: boolean;
  /** Where the payment page sends them back to (same site only). */
  callbackPath?: string;
}) {
  const handleUpgrade = async () => {
    if (!user?.email) {
      toast.error("User email is missing");
      return;
    }

    const toastId = toast.loading("Initializing payment...");

    try {
      const res = await fetch("/api/payment/init", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          // The server sets the amount from the admin price; this is only for logging.
          amount: premiumPrice * 100,
          email: user.email,
          callbackUrl: `${window.location.origin}${callbackPath}`,
        }),
      });

      const data = await res.json();

      if (!res.ok || !data.authorization_url) {
        throw new Error(data.error || "Payment initialization failed");
      }

      // Redirect to Paystack via IpBok
      window.location.href = data.authorization_url;
      
    } catch (error: any) {
      console.error(error);
      toast.error(error.message || "Failed to start payment", { id: toastId });
    }
  };

  return (
    <button
      type="button"
      onClick={handleUpgrade}
      disabled={disabled}
      style={style}
      className={
        className ||
        "cursor-pointer w-full bg-primary text-white py-4 rounded-2xl font-black text-sm hover:opacity-90 shadow-lg transition-all active:scale-95"
      }
    >
      {children || "Upgrade Now"}
    </button>
  );
}
