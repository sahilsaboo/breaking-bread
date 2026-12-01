import type { NextConfig } from "next";

// Where the FastAPI backend runs. The browser only ever calls /api on this
// site's own domain, and Next.js forwards those requests here. Set BACKEND_URL
// in Vercel's project settings; locally it defaults to the uvicorn dev server.
const backendUrl = (process.env.BACKEND_URL ?? "http://localhost:8000").replace(/\/$/, "");

const nextConfig: NextConfig = {
  // Recipe card pictures: video covers stored in Supabase Storage (backend/app/thumbnails.py).
  images: {
    remotePatterns: [{ protocol: "https", hostname: "*.supabase.co", pathname: "/storage/v1/object/public/thumbnails/**" }],
  },
  // Favorites moved onto the landing page; keep old links working.
  async redirects() {
    return [{ source: "/favorites", destination: "/#my-favorites", permanent: false }];
  },
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${backendUrl}/api/:path*` }];
  },
};

export default nextConfig;
