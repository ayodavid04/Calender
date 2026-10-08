import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Stamped into every build, so an open app can tell a newer version has gone live.
  env: { NEXT_PUBLIC_BUILD: String(Date.now()) },
  async headers() {
    return [
      {
        // Always fetch the newest service worker so updates reach the phone.
        source: "/sw.js",
        headers: [
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
        ],
      },
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        ],
      },
    ];
  },
};

export default nextConfig;
