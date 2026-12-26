import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  typescript: {
    ignoreBuildErrors: true,
  },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "img.youtube.com",
      },
      {
        // Slackblast bot hosts uploaded backblast photos here.
        protocol: "https",
        hostname: "storage.googleapis.com",
      },
      {
        protocol: "https",
        hostname: "files.slack.com",
      },
      {
        // Photos uploaded by hand in Slack, re-hosted by slackImages.ts.
        protocol: "https",
        hostname: "*.public.blob.vercel-storage.com",
      },
    ],
  },
  turbopack: {
    root: ".",
  },
  // Pages folded into others on 2026-12-26. New Here now holds what FNGs
  // and What to Expect said; Community said what About says.
  async redirects() {
    return [
      { source: "/fng", destination: "/new-here", permanent: true },
      { source: "/what-to-expect", destination: "/new-here", permanent: true },
      { source: "/community", destination: "/about", permanent: true },
    ];
  },
  // Read with fs at request time (knowledge markdown, assistant persona), so
  // they are named here rather than left to file tracing.
  outputFileTracingIncludes: {
    '/api/search': ['./data/**/*.md'],
    '/api/search/answer': ['./data/**/*.md'],
    '/api/assistant': ['./data/**/*.md'],
  },
};

export default nextConfig;
