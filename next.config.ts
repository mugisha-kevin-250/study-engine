import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Render runs Next.js as a Node server so authenticated API routes and MongoDB/GridFS can execute.
  // Keep this as a server build; static export would disable the practical assessment API.
  trailingSlash: true,
  reactStrictMode: true,
  images: { unoptimized: true },
};

export default nextConfig;
