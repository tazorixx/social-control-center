import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  serverExternalPackages: ["@pilio/gemini-watermark-remover", "sharp", "playwright", "@playwright/test"],
};

export default nextConfig;
