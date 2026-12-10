import type { NextConfig } from "next";

// Event pages show live totals, so they are rendered on request.
// Cache Components (the scaffold default) is turned off on purpose.
const nextConfig: NextConfig = {
  cacheComponents: false,
  partialPrefetching: false,
};

export default nextConfig;
