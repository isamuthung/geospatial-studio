import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  // Local agents and bookmarks often use 127.0.0.1 while `next dev` binds as
  // localhost — without this, /_next chunks/HMR are blocked and public /s /m
  // pages can stick on their SSR "Loading…" shell.
  allowedDevOrigins: ["127.0.0.1", "localhost"],
  // Hide the floating Next.js "N" / route-bundler badge in local dev.
  devIndicators: false,
  experimental: {
    // Admin Catalog uploads are 3 GiB. User uploads stay at 1 GiB in the
    // browser and on the private API; this proxy ceiling has to fit the larger one.
    proxyClientMaxBodySize: "3072mb",
    serverActions: { bodySizeLimit: "3072mb" },
  },
  async redirects() {
    return [
      {
        source: "/home/intelligence",
        destination: "/home",
        permanent: false,
      },
      {
        source: "/home/platforms",
        destination: "/home",
        permanent: false,
      },
      {
        source: "/home/documentation",
        destination: "/home",
        permanent: false,
      },
    ];
  },
};

export default nextConfig;
