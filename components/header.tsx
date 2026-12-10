
import Link from "next/link";
import Image from "next/image";
import AuthStatus from "@/components/auth-status";

const nav = [
  { href: "/", label: "홈", shortLabel: "홈" },
  { href: "/growth", label: "성장일기", shortLabel: "성장일기" },
  { href: "/community", label: "커뮤니티", shortLabel: "커뮤니티" },
  {
    href: "/guide",
    label: "육지거북 가이드",
    shortLabel: "육지거북",
  },
  {
    href: "/species",
    label: "수생거북 가이드",
    shortLabel: "수생거북",
  },
];

export default function Header() {
  return (
    <header className="sticky top-0 z-50 border-b border-[#e5ebdf] bg-[#fffefa]/95 backdrop-blur">
      <div className="container-site flex min-h-[68px] items-center justify-between gap-2 py-3 md:min-h-[76px] md:gap-3">
        <Link
          href="/"
          className="flex min-w-0 shrink-0 items-center gap-2 md:gap-3"
          aria-label="거북이처럼 홈으로 이동"
        >
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#e4efdc] text-[#64866a] md:h-11 md:w-11">
            <Image
              src="/lt-turtle-symbol.png"
              alt=""
              width={256}
              height={151}
              className="h-auto w-[34px] md:w-[38px]"
              unoptimized
            />
          </div>

          <div className="min-w-0">
            <div className="font-hand text-xl font-bold leading-tight text-[#405a46] sm:text-2xl">
              거북이처럼
            </div>
            <div className="text-[10px] text-[#8b9c87] sm:text-[11px]">
              조금 느리면 어때
            </div>
          </div>
        </Link>

        <div className="flex min-w-0 items-center gap-2 lg:gap-5">
          <nav
            aria-label="PC 주요 메뉴"
            className="hidden items-center gap-2 md:flex lg:gap-4 xl:gap-5"
          >
            {nav.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="whitespace-nowrap text-xs font-semibold text-[#607764] transition hover:text-[#3e6647] lg:text-sm"
              >
                <span className="xl:hidden">
                  {item.shortLabel}
                </span>
                <span className="hidden xl:inline">
                  {item.label}
                </span>
              </Link>
            ))}
          </nav>

          <div className="min-w-0 shrink-0">
            <AuthStatus />
          </div>
        </div>
      </div>
    </header>
  );
}
