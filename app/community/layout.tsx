import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "커뮤니티 | 거북이처럼",
  description: "거북이 사육 정보를 나누고 일상을 공유하는 LIKE TURTLE 커뮤니티입니다.",
  openGraph: {
    type: "website",
    locale: "ko_KR",
    url: "/community",
    siteName: "LIKE TURTLE",
    title: "커뮤니티 | 거북이처럼",
    description: "거북이 사육 정보를 나누고 일상을 공유하는 LIKE TURTLE 커뮤니티입니다.",
    images: [{ url: "/tortoise-hero.png", width: 1645, height: 386, alt: "거북이처럼 - 조금 느리면 어때" }],
  },
  alternates: { canonical: "/community" },
};

export default function CommunityLayout({ children }: { children: ReactNode }) {
  return children;
}
