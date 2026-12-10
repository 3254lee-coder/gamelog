import type { Metadata } from "next";
import type { ReactNode } from "react";
export const metadata: Metadata = {
  title: "육지거북 사육 가이드",
  description: "육지거북을 처음 키울 때 필요한 사육장, 온도와 습도, UVB 조명, 먹이 관리의 기본을 알아보세요.",
  alternates: { canonical: "/guide" },
};
export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
