const canonicalOrigin = "https://liketurtle.co.kr";
const publicPaths = ["/", "/guide", "/species", "/community", "/privacy", "/terms"];
const postPath = "/community/:id([a-fA-F0-9]{8}(?:-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12})";

const nextConfig = {
  async redirects() {
    if (process.env.VERCEL_ENV !== "production") return [];

    // Redirect public content only. Existing login, recovery, API and robots URLs stay reachable.
    const has = [{ type: "host", value: "(?:like-turtle\\.vercel\\.app|www\\.liketurtle\\.co\\.kr)" }];
    const missing = ["code", "token", "token_hash", "access_token", "refresh_token", "error"].map(
      (key) => ({ type: "query", key }),
    );

    return [
      ...publicPaths.map((source) => ({ source, destination: canonicalOrigin + source, statusCode: 301, has, missing })),
      { source: postPath, destination: canonicalOrigin + "/community/:id", statusCode: 301, has, missing },
    ];
  },
};

export default nextConfig;
