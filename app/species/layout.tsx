import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "수생거북 사육 가이드 | 거북이처럼",
  description: "수생거북 사육에 필요한 기초 정보를 안내합니다.",
  openGraph: {
    type: "website",
    locale: "ko_KR",
    url: "/species",
    siteName: "LIKE TURTLE",
    title: "수생거북 사육 가이드 | 거북이처럼",
    description: "수생거북 사육에 필요한 기초 정보를 안내합니다.",
    images: [{ url: "/tortoise-hero.png", width: 1645, height: 386, alt: "거북이처럼 - 조금 느리면 어때" }],
  },
  alternates: { canonical: "/species" },
};

export default function SpeciesLayout({ children }: { children: ReactNode }) {
  return children;
}
