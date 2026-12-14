import type { NextConfig } from "next";

const backendUrl = process.env.BACKEND_URL?.replace(/\/$/, "");

const nextConfig: NextConfig = {
  // Keep the application server-rendered: the backend owns authenticated APIs,
  // MongoDB/GridFS access, and practical-assessment processing.
  trailingSlash: true,
  reactStrictMode: true,
  images: { unoptimized: true },
  async rewrites() {
    // The dedicated frontend proxies same-origin API requests to the backend.
    // This avoids exposing browser-side API credentials and avoids cross-origin
    // cookie/CORS issues for the existing application.
    if (!backendUrl) return [];
    return {
      beforeFiles: [
        {
          source: "/api/:path*",
          destination: `${backendUrl}/api/:path*`,
        },
      ],
    };
  },
};

export default nextConfig;
