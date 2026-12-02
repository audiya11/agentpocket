import type { NextConfig } from "next";

// Static-export mode (GitHub Pages demo): NEXT_STATIC_EXPORT=1 pnpm build
// Produces web/out/ with basePath /agentpocket. The relay API route and the
// dynamic receipts route are moved aside for this build (see README,
// "Live demo"); the default server build is unchanged.
const staticExport = process.env.NEXT_STATIC_EXPORT === "1";

const config: NextConfig = {
  // The shared config package ships TypeScript source.
  transpilePackages: ["@aevum-kit/aevum"],
  ...(staticExport
    ? {
        output: "export" as const,
        basePath: "/agentpocket",
        trailingSlash: true,
      }
    : {}),
};

export default config;
