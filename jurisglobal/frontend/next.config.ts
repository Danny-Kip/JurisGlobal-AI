import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Cache Components prerenders client-component markup into a cached shell.
  // When static text in a client component changes, the cached shell and the
  // client bundle can come from different revisions, causing hydration
  // mismatches. This app does not use "use cache" or cacheTag/cacheLife.
  cacheComponents: false,
  partialPrefetching: false,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
