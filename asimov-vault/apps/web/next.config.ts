import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // The SDK and the off-chain builders ship as ESM from their own `dist/`
  // directories. They are already compiled, so they need no transform, only
  // resolution through the workspace and the two file: dependencies.
  transpilePackages: ["@asimov-vault/sdk", "asimov-vault-off-chain"],
  eslint: { ignoreDuringBuilds: true },
};

export default nextConfig;
