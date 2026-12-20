import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // A self-contained server for the container image (FE #151). The `/api` pass-through is `src/proxy.ts`, which reads
  // the backend origin at run time.
  output: "standalone",
};

export default nextConfig;
