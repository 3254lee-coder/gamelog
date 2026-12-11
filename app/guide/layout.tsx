import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "육지거북 사육 가이드 | 거북이처럼",
  description: "육지거북 사육에 필요한 기초 정보를 안내합니다.",
  alternates: { canonical: "/guide" },
};

export default function GuideLayout({ children }: { children: ReactNode }) {
  return children;
}
