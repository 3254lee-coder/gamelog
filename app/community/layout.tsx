import type { Metadata } from "next";
import type { ReactNode } from "react";
export const metadata: Metadata = {
  title: "커뮤니티",
  description: "반려 거북이 사육 경험과 질문을 나누는 LIKE TURTLE 커뮤니티입니다.",
  alternates: { canonical: "/community" },
};
export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
