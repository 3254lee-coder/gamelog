import type { Metadata } from "next";
import type { ReactNode } from "react";
export const metadata: Metadata = {
  title: "수생거북 사육 가이드",
  description: "수생거북의 종류와 어항, 육지 쉼터, 여과, 수온 및 먹이 관리의 기본을 알아보세요.",
  alternates: { canonical: "/species" },
};
export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
