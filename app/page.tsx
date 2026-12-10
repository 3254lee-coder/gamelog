import type { Metadata } from "next";

import Image from "next/image";
import Link from "next/link";

import {
  ArrowRight,
  Heart,
  MessageCircle,
  NotebookPen,
  Sparkles,
  Turtle,
  Waves,
} from "lucide-react";

import HomeCommunity from "@/components/home-community";

const categories = [
  {
    title: "성장일기",
    description: "우리 거북이의 소중한 성장 기록",
    details: "거북이 등록 · 체중 · 등갑 길이 · 성장 그래프",
    icon: NotebookPen,
    background: "#f8ebed",
    color: "#b27d8b",
    href: "/growth",
  },
  {
    title: "커뮤니티",
    description: "질문하고 일상을 나누는 공간",
    details: "자유게시판 · 정보 공유 · 사진",
    icon: MessageCircle,
    background: "#eaf1f8",
    color: "#6c8ca9",
    href: "/community",
  },
  {
    title: "사육 가이드 - 육지거북",
    description: "육지거북을 위한 사육 기초 정보",
    details: "사육장 · 온습도 · UVB · 먹이",
    icon: Turtle,
    background: "#edf5e8",
    color: "#608566",
    href: "/guide",
  },
  {
    title: "사육 가이드 - 수생거북",
    description: "수생거북을 위한 사육 기초 정보",
    details: "수조 · 여과 · 수질 · 일광욕",
    icon: Waves,
    background: "#f8f0df",
    color: "#a18558",
    href: "/species",
  },
];

const homeTitle = "거북이처럼 (LIKE TURTLE) - 거북이 전문 커뮤니티";
const homeDescription =
  "거북이처럼 (LIKE TURTLE)은 육지거북과 수생거북 사육 정보를 함께 나누는 커뮤니티입니다. 종별 가이드를 읽고 거북이의 성장일기를 남겨 보세요.";

const website = {
  "@context": "https://schema.org",
  "@type": "WebSite",
  name: "거북이처럼",
  alternateName: ["LIKE TURTLE", "라이크터틀"],
  url: "https://liketurtle.co.kr/",
};

export const metadata: Metadata = {
  title: { absolute: homeTitle },
  description: homeDescription,
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    locale: "ko_KR",
    siteName: "거북이처럼 | LIKE TURTLE",
    title: homeTitle,
    description: homeDescription,
    url: "/",
    images: [{ url: "/tortoise-hero.png", width: 1645, height: 386, alt: "거북이처럼 - 조금 느리면 어때" }],
  },
};

export default function HomePage() {
  return (
    <main className="container-site min-h-screen min-w-0 pb-28 pt-4 text-[#405a46] sm:pt-8 md:pb-24">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(website).replace(/</g, "\\u003c") }}
      />
      {/* 기존 메인 배너 */}
      <section className="overflow-hidden rounded-[20px] bg-[#edf4e7] shadow-sm sm:rounded-[28px]">
        <Image
          src="/tortoise-hero.png"
          alt="거북이처럼 - 조금 느리면 어때"
          width={1645}
          height={386}
          priority
          sizes="(max-width: 768px) 100vw, 1200px"
          className="h-auto w-full"
        />
      </section>

      {/* 환영 문구 */}
      <section className="px-1 pb-3 pt-9 text-center sm:px-2 sm:pb-5 sm:pt-12">
        <div className="mb-4 flex items-center justify-center gap-2 text-[#86a58a]">
          <Sparkles size={17} />

          <span className="text-[10px] font-bold tracking-[0.12em] sm:text-xs sm:tracking-[0.18em]">
            WELCOME TO OUR LITTLE WORLD
          </span>

          <Sparkles size={17} />
        </div>

        <h1 className="font-hand text-[30px] leading-[1.4] sm:text-4xl md:text-5xl">
          거북이와 함께하는

          <br className="sm:hidden" />

          느리고 따뜻한 일상
        </h1>

        <p className="mx-auto mt-4 max-w-2xl break-keep text-[13px] leading-7 text-[#788b79] sm:mt-5 sm:text-sm sm:leading-8 md:text-base">
          처음 거북이를 키우는 분도,

          <br className="sm:hidden" />

          오랫동안 함께해 온 분도 환영해요.

          <br className="hidden sm:block" />

          서로 배우고, 질문하고, 작은 성장을

          <br className="sm:hidden" />

          함께 기록하는 공간입니다.
        </p>
      </section>

      {/* 주요 메뉴 */}
      <section className="mt-8 sm:mt-9">
        <div className="mb-4 flex items-end justify-between gap-3 sm:mb-6">
          <div>
            <p className="mb-1 text-[11px] font-bold tracking-[0.16em] text-[#8ca18a] sm:mb-2 sm:text-xs">
              EXPLORE
            </p>

            <h2 className="font-hand text-[28px] sm:text-3xl md:text-4xl">
              무엇을 해볼까요?
            </h2>
          </div>

          <span className="shrink-0 text-[11px] text-[#9ba99a] sm:text-xs">
            천천히 둘러보세요
          </span>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:gap-4">
          {categories.map((category) => {
            const Icon = category.icon;

            return (
              <Link
                key={category.href}
                href={category.href}
                className="group flex min-h-[200px] min-w-0 flex-col rounded-[20px] border border-white/80 p-4 shadow-sm transition hover:-translate-y-1 hover:shadow-md sm:min-h-[230px] sm:rounded-[24px] sm:p-6"
                style={{
                  backgroundColor: category.background,
                }}
              >
                <div className="flex items-start justify-between gap-2">
                  <div
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/75 sm:h-14 sm:w-14 sm:rounded-2xl"
                    style={{
                      color: category.color,
                    }}
                  >
                    <Icon
                      size={25}
                      strokeWidth={1.7}
                      className="sm:h-[30px] sm:w-[30px]"
                    />
                  </div>

                  <ArrowRight
                    size={19}
                    className="shrink-0 transition group-hover:translate-x-1"
                    style={{
                      color: category.color,
                    }}
                  />
                </div>

                <div className="mt-auto pt-5 sm:mt-8 sm:pt-0">
                  <h3 className="font-hand break-keep text-[21px] leading-snug sm:text-3xl">
                    {category.title}
                  </h3>

                  <p className="mt-2 break-keep text-[12px] leading-5 text-[#687c6b] sm:text-sm sm:leading-7">
                    {category.description}
                  </p>

                  <p className="mt-4 hidden text-xs text-[#8c9b8a] sm:block">
                    {category.details}
                  </p>
                </div>
              </Link>
            );
          })}
        </div>
      </section>

      {/* 인기 게시글 및 최신 이야기 */}
      <section className="mt-11 sm:mt-16">
        <div className="mb-4 flex items-end justify-between gap-3 sm:mb-6">
          <div>
            <p className="mb-1 text-[11px] font-bold tracking-[0.16em] text-[#8ca18a] sm:mb-2 sm:text-xs">
              COMMUNITY
            </p>

            <h2 className="font-hand text-[28px] sm:text-3xl md:text-4xl">
              우리들의 이야기
            </h2>
          </div>

          <Link
            href="/community"
            className="inline-flex min-h-10 shrink-0 items-center gap-1 text-xs font-bold text-[#668b6c] hover:text-[#405a46] sm:text-sm"
          >
            전체 게시글
            <ArrowRight size={17} />
          </Link>
        </div>

        <HomeCommunity />

        <div className="mt-6 text-center">
          <Link
            href="/community"
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-[#668b6c] px-7 py-3 text-sm font-bold text-white transition hover:bg-[#527558]"
          >
            커뮤니티 둘러보기
            <ArrowRight size={17} />
          </Link>
        </div>
      </section>

      {/* 사이트 소개 */}
      <section className="mt-11 rounded-[22px] border border-[#e5ecdf] bg-[#f8faf5] px-5 py-7 sm:mt-16 sm:rounded-[28px] sm:px-7 sm:py-11 md:px-12">
        <div className="flex flex-col items-start gap-4 sm:gap-6 md:flex-row md:items-center">
          <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-[#e5efdf] text-[#739578] sm:h-20 sm:w-20 sm:rounded-[24px]">
            <Image
              src="/lt-turtle-symbol.png"
              alt=""
              width={256}
              height={151}
              className="h-auto w-12 sm:w-[68px]"
              unoptimized
            />
          </div>

          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-bold tracking-[0.16em] text-[#91a590] sm:text-xs">
              OUR STORY
            </p>

            <h2 className="font-hand mt-2 text-[28px] sm:text-3xl md:text-4xl">
              조금 느리면 어때
            </h2>

            <p className="mt-3 break-keep text-[13px] leading-7 text-[#738674] sm:mt-4 sm:text-sm sm:leading-8">
              거북이의 속도에 맞춰 천천히 배우고,
              소중한 순간을 함께 나누는 곳.

              <br className="hidden sm:block" />

              「거북이처럼 (LIKE TURTLE)」은 모든 거북이와 사육자를 위한
              따뜻한 커뮤니티를 꿈꿉니다.
            </p>
          </div>
        </div>
      </section>

      {/* 하단 안내 */}
      <section className="mt-11 rounded-[22px] bg-[#e9f1e5] px-5 py-9 text-center sm:mt-16 sm:rounded-[28px] sm:px-7 sm:py-12">
        <Heart
          size={29}
          className="mx-auto text-[#84a487]"
        />

        <h2 className="font-hand mx-auto mt-4 max-w-xl break-keep text-[27px] leading-snug sm:text-3xl md:text-4xl">
          함께하면 더 즐거운 거북이 생활
        </h2>

        <p className="mt-4 break-keep text-[13px] leading-7 text-[#718573] sm:text-sm">
          작은 궁금증도 편하게 나눌 수 있는 공간을
          만들어가고 있습니다.
        </p>

        <Link
          href="/community"
          className="mt-6 inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-[#668b6c] px-7 py-3 text-sm font-bold text-white transition hover:bg-[#527558]"
        >
          함께하기
          <ArrowRight size={17} />
        </Link>
      </section>
    </main>
  );
}
