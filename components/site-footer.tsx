import Image from "next/image";
import Link from "next/link";
import { Mail } from "lucide-react";

const partnershipEmail = "3254lee@naver.com";
const partnershipHref =
  `mailto:${partnershipEmail}?subject=` +
  encodeURIComponent("[LIKE TURTLE] 광고 및 제휴 문의");

export default function SiteFooter({ withdrawalEmail }: { withdrawalEmail: string }) {
  return (
    <footer className="mt-24 border-t border-[#dce5d8] bg-[#f5f7f0] max-md:mb-20">
      <div className="container-site py-5 sm:py-6">
        <div className="flex items-center gap-3 border-b border-[#dce5d8] pb-4">
          <Image
            src="/lt-turtle-symbol.png"
            alt=""
            width={256}
            height={151}
            className="h-auto w-10 shrink-0"
            unoptimized
          />
          <div>
            <p className="font-hand text-lg font-bold text-[#405a46]">거북이처럼 | LIKE TURTLE</p>
            <p className="text-xs text-[#708570]">조금 느리면 어때</p>
          </div>
        </div>

        <div className="grid border-b border-[#dce5d8] py-4 sm:grid-cols-2">
          <nav aria-label="서비스 안내" className="pb-3 sm:pb-0 sm:pr-6">
            <h2 className="text-sm font-bold text-[#405a46]">서비스 안내</h2>
            <div className="mt-1 flex flex-wrap items-center gap-x-4 text-xs text-[#405a46]">
              <Link href="/terms" className="inline-flex min-h-10 items-center hover:underline">
                이용약관
              </Link>
              <Link href="/privacy" className="inline-flex min-h-10 items-center hover:underline">
                개인정보처리방침
              </Link>
              <a href={withdrawalEmail} className="inline-flex min-h-10 items-center hover:underline">
                회원 탈퇴 문의
              </a>
            </div>
          </nav>

          <section
            aria-labelledby="footer-partnership"
            className="border-t border-[#dce5d8] pt-3 sm:border-l sm:border-t-0 sm:pl-6 sm:pt-0"
          >
            <h2 id="footer-partnership" className="text-sm font-bold text-[#405a46]">
              광고 및 제휴 문의
            </h2>
            <p className="mt-1 text-sm text-[#708570]">거북이처럼과 함께할 파트너를 기다립니다.</p>
            <a
              href={partnershipHref}
              className="inline-flex min-h-10 max-w-full select-text items-center gap-2 break-all text-sm font-semibold text-[#65876a] hover:underline"
            >
              <Mail size={16} className="shrink-0" aria-hidden="true" />
              {partnershipEmail}
            </a>
          </section>
        </div>

        <p className="pt-3 text-xs text-[#708570]">© 2026 LIKE TURTLE. All rights reserved.</p>
      </div>
    </footer>
  );
}
