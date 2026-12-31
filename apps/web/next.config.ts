import type { NextConfig } from "next";

// Baseline security headers for every page and API response.
const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(self)" },
];

const nextConfig: NextConfig = {
  transpilePackages: ["@ipcosy/ip-socket", "@ipcosy/db"],
  poweredByHeader: false,
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "lh3.googleusercontent.com",
      },
    ],
  },
  async headers() {
    // Mock branch only: let the layout-check page frame the invite mock and the sign-in error page (same site).
    const frameable = securityHeaders.filter((h) => h.key !== "X-Frame-Options" && h.key !== "Content-Security-Policy").concat({ key: "X-Frame-Options", value: "SAMEORIGIN" });
    return [
      { source: "/((?!invite-mock|invite-expired).*)", headers: securityHeaders },
      { source: "/invite-mock", headers: frameable },
      { source: "/invite-expired", headers: frameable },
    ];
  },
};

export default nextConfig;
