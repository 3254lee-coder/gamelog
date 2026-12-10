import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  if (process.env.VERCEL_ENV === "preview") {
    return { rules: { userAgent: "*", disallow: "/" } };
  }

  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [
        "/my",
        "/growth",
        "/api/",
      ],
    },

    sitemap: "https://liketurtle.co.kr/sitemap.xml",
  };
}
