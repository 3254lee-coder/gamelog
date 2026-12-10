import type { Metadata } from "next";
import type { ReactNode } from "react";
import { SafetyProvider } from "@/components/member-safety";
import Header from "@/components/header";
import MobileNav from "@/components/mobile-nav";
import SiteAnalytics from "@/components/site-analytics";
import SiteFooter from "@/components/site-footer";
import { PUBLIC_CONTACT_EMAIL } from "@/lib/signup-policy";
import "./globals.css";

const siteUrl = "https://liketurtle.co.kr";

const siteName = "거북이처럼 | LIKE TURTLE";

const siteDescription =
  "조금 느리면 어때. 육지거북과 수생거북 사육 가이드, 커뮤니티, 성장일기를 함께하는 따뜻한 반려 거북이 공간.";

const withdrawalEmail =
  `mailto:${PUBLIC_CONTACT_EMAIL}?subject=` +
  encodeURIComponent("LIKE TURTLE 회원 탈퇴 문의") +
  "&body=" +
  encodeURIComponent(
    "안녕하세요.\nLIKE TURTLE 회원 탈퇴를 문의합니다.\n\n가입 이메일: \n문의 내용: \n\n※ 비밀번호는 입력하지 마세요.",
  );

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),

  applicationName: "LIKE TURTLE",

  title: {
    default: siteName,
    template: "%s | 거북이처럼",
  },

  description: siteDescription,

  keywords: [
    "거북이처럼",
    "LIKE TURTLE",
    "반려 거북이",
    "육지거북",
    "수생거북",
    "육지거북 사육",
    "수생거북 사육",
    "거북이 사육 가이드",
    "거북이 커뮤니티",
    "거북이 성장일기",
    "거북이 키우기",
    "거북이 사육방법",
    "거북이 정보",
    "호스필드 육지거북",
    "헤르만 육지거북",
    "설카타 육지거북",
  ],

  icons: {
    icon: { url: "/lt-favicon-v1.ico", type: "image/x-icon", sizes: "16x16 32x32 48x48" },
  },

  verification: {
    google: "obvuDWQvvT_CjtlPoauYG-3e0I1M1x0InlZv6BB3azg",
    other: {
      "naver-site-verification": "8a5e23f07570a598e9526aa7730a22523ee64d76",
    },
  },

  openGraph: {
    type: "website",
    locale: "ko_KR",
    url: siteUrl,
    siteName,
    title: siteName,
    description: siteDescription,
    images: [
      {
        url: "/tortoise-hero.png",
        width: 1645,
        height: 386,
        alt: "거북이처럼 - 조금 느리면 어때",
      },
    ],
  },

  twitter: {
    card: "summary_large_image",
    title: siteName,
    description: siteDescription,
    images: ["/tortoise-hero.png"],
  },

  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-image-preview": "large",
      "max-snippet": -1,
      "max-video-preview": -1,
    },
  },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ko">
      <body className="min-w-0 overflow-x-hidden">
        <SafetyProvider>
          <Header />

          {children}

          <SiteFooter withdrawalEmail={withdrawalEmail} />

          <MobileNav />
        </SafetyProvider>

        <SiteAnalytics />
      </body>
    </html>
  );
}
