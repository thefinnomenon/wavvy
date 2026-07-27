import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  allowedDevOrigins: [
    "192.168.7.248",
    "wrote-description-hypothetical-conduct.trycloudflare.com",
  ],
  reactStrictMode: true,
};

export default nextConfig;
