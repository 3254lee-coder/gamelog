import type { Metadata } from "next";

import Link from "next/link";
import {
  ArrowLeft,
  Mail,
  ShieldCheck,
  Turtle,
} from "lucide-react";

import { PUBLIC_CONTACT_EMAIL as email, SIGNUP_POLICY_VERSION as policyVersion } from "@/lib/signup-policy";

const sections = [
  {
    title: "1. 개인정보의 처리 목적",
    items: [
      "LIKE TURTLE(거북이처럼)은 회원가입, 로그인, 회원 관리, 커뮤니티 운영, 성장일기 제공, 서비스 보안 및 이용자 문의 처리를 위해 개인정보를 처리합니다.",
      "서비스 제공 계약의 체결 및 이행에 필요한 개인정보는 개인정보 보호법 제15조 제1항 제4호에 따른 범위에서 처리하며, 별도의 동의가 필요한 경우 관련 법령에 따른 동의를 받습니다.",
    ],
  },
  {
    title: "2. 처리하는 개인정보 항목",
    items: [
      "회원가입 및 인증: 이메일 주소, 비밀번호 관련 인증정보, 닉네임, 회원 식별번호, 가입일시, 약관 동의 및 개인정보 처리 안내 확인 기록",
      "Google 계정 가입·로그인: 인증에 필요한 Google 계정 이메일 주소와 Google이 제공하는 기본 프로필 정보(이름 및 프로필 이미지), Supabase Auth의 회원 식별정보. Gmail·Google Drive 접근 권한은 요청하지 않습니다.",
      "커뮤니티 이용: 작성자 식별정보, 닉네임, 게시글, 댓글, 좋아요, 첨부 사진 및 작성일시",
      "기존 GAMELOG 테이블의 리뷰: 회원 식별정보와 리뷰 내용(현재 LIKE TURTLE 화면 기능에서는 사용하지 않지만 탈퇴 시 Auth 외래 키에 따라 함께 삭제됨)",
      "성장일기 이용: 회원 식별정보, 거북이 이름과 종류, 생일 및 입양일, 성장 기록, 메모 및 첨부 사진",
      "문의 처리: 이용자가 이메일로 제공하는 주소와 문의 내용. 일반 문의와 회원 탈퇴 신청 메일은 접수일부터 30일 보유한 뒤 삭제합니다.",
      "서비스 제공 과정에서 IP 주소, 접속기록, 오류기록 등 기술적 정보가 처리될 수 있습니다.",
      "비밀번호 인증은 Supabase Auth를 이용하며 운영자는 이용자에게 이메일로 비밀번호 제공을 요구하지 않습니다.",
      "게시글, 사진 및 성장일기 등록은 이용자가 해당 기능을 선택하여 사용하는 경우에 처리됩니다.",
    ],
  },
  {
    title: "2-1. 아동 및 미성년자의 개인정보 처리",
    items: [
      "회원가입은 만 14세 이상만 가능하며, 가입할 때 만 14세 이상인지 확인합니다.",
      "만 14세 미만은 회원가입을 할 수 없습니다. 생년월일, 신분증 및 보호자 정보는 수집하지 않습니다.",
      "만 19세 미만 이용자의 계약과 관련해 법정대리인의 동의가 법률상 필요한 경우에는 해당 동의를 받아야 합니다.",
    ],
  },
  {
    title: "3. 개인정보의 처리 및 보유 기간",
    items: [
      "회원 인증정보 및 프로필: 회원 탈퇴 시까지",
      "게시글, 댓글, 좋아요, 성장일기 및 거북이 정보와 사진: 이용자의 삭제 또는 회원 탈퇴 시까지",
      "문의 정보: 문의 접수일부터 30일",
      "법령상 보존 의무가 있는 정보는 해당 법령이 정한 기간 동안 필요한 범위에서 별도 보존합니다.",
      "회원 탈퇴는 운영자 이메일 신청 후 수동 처리합니다. 탈퇴 시 기존 GAMELOG 리뷰(user_id 연결분)도 함께 삭제합니다.",
      "운영 데이터베이스는 암호화된 백업으로 보호합니다. 백업 복구점은 생성 후 최대 30일 보관하고, 보유기간이 끝나면 파기합니다.",
      "회원 탈퇴 처리 뒤에도 해당 회원의 정보가 포함된 기존 백업은 백업 만료 전까지 접근이 제한된 암호화 상태로 남을 수 있습니다. 백업을 복구하는 경우 이미 탈퇴한 회원의 삭제를 다시 적용합니다.",
    ],
  },
  {
    title: "4. 공개 및 비공개 정보",
    items: [
      "커뮤니티에 등록한 게시글, 댓글 및 첨부 사진은 다른 이용자에게 공개될 수 있습니다.",
      "게시글 사진은 비공개 저장소 전환 이후 게시글의 열람 권한이 있는 이용자에게 유효기간이 제한된 사진 주소로 제공됩니다.",
      "성장일기와 거북이 관련 사진은 회원별 접근 권한을 적용하여 관리하며, 성장일기 사진은 비공개 저장소를 이용합니다.",
      "로그인 회원이 상대 회원을 차단하면 차단한 회원의 화면과 직접 API 조회에서 상대의 게시글·댓글 및 관련 알림이 숨겨집니다. 비회원의 공개 게시물 열람에는 차단 설정을 적용하지 않습니다.",
      "공개 게시글과 댓글에 본인 또는 다른 사람의 민감한 개인정보를 포함하지 않도록 주의해 주세요.",
    ],
  },
  {
    title: "5. 개인정보의 제3자 제공",
    items: [
      "운영자는 개인정보의 제3자 제공이 필요한 경우 관련 법령에서 정한 적법한 근거와 절차에 따라 처리합니다.",
      "별도 동의가 필요한 제3자 제공은 제공받는 자, 제공 목적, 항목 및 보유 기간 등을 안내하고 동의를 받습니다.",
    ],
  },
  {
    title: "6. 개인정보 처리위탁 및 국외 이전",
    items: [
      "서비스 제공에 이용하는 외부 서비스는 다음과 같습니다.",
      "Supabase: 회원 인증, 데이터베이스 및 사진 파일 저장. 운영 기본 데이터베이스는 서울 리전(ap-northeast-2)에 있습니다.",
      "Vercel: 웹페이지와 정적 파일 호스팅 및 전달. 가입 연령·약관 확인 API는 Supabase Edge Function으로 처리합니다. 이메일 인증 메일은 Supabase Auth가 발송합니다. 회원 탈퇴는 운영자 이메일 신청 후 수동 처리합니다.",
      "Google 개인 Gmail SMTP: 가입 확인과 비밀번호 재설정 메일을 보낼 때 수신 이메일 주소와 인증 링크·코드가 포함된 메일 본문을 처리합니다.",
      "Google OAuth: Google 계정 소유 확인과 로그인에 이용합니다. 요청 범위는 openid, email, profile이며 Gmail·Google Drive API 접근 권한은 요청하지 않습니다.",
      "Supabase의 데이터베이스가 서울에 위치하더라도 일부 서비스 운영, 기술적 지원 또는 로그 처리가 국외에서 이루어질 수 있습니다.",
      "가입 연령 확인과 Google 가입 심사는 Supabase Edge Function에서 처리하며, 해당 함수는 서울 리전(ap-northeast-2)에서 실행하도록 지정합니다. Vercel에는 가입 이메일, 닉네임, 연령 확인 및 인증 요청 본문을 전달하지 않습니다.",
      "Vercel은 웹페이지 제공 과정에서 접속 IP 주소, IP로 추정한 도시·국가, 브라우저·기기 정보, 요청 시각·경로, 로그와 오류 정보를 자체 서비스 운영·보안 목적으로 수집할 수 있습니다. Vercel은 이러한 서비스 생성 정보를 자체 처리자로 다루며 미국 및 서비스 운영 국가에서 처리할 수 있다고 공개합니다. 정해진 최대 보유 일수는 공개하지 않고 필요한 기간 동안 보유한다고 안내합니다.",
      "국외 이전 대상 정보는 계정 이메일과 인증 식별자, 이용자가 입력한 닉네임·게시글·댓글·성장 기록, 첨부 사진, IP 주소·접속·오류·서비스 로그입니다. 목적은 회원 인증, 데이터베이스·파일 저장, 웹서비스 제공, 보안·장애 대응 및 기술 지원입니다. 서비스 이용 시 암호화된 네트워크를 통해 전송되고, 승인된 원격 지원·운영 및 로그 처리 과정에서 처리될 수 있습니다.",
      "주 데이터베이스·Auth·Storage 리전은 대한민국(서울)입니다. Supabase, Inc.가 서비스를 제공하며, 공급자 공개 자료에 따라 미국·싱가포르의 지원·운영 인력 접근, EU 지역의 일부 서비스 로그 처리, 설정에 따른 글로벌 CDN 파일 전달이 있을 수 있습니다. 개별 재수탁자는 Supabase의 최신 공개 목록을 따릅니다.",
      "회원 데이터와 파일은 계정·콘텐츠의 삭제 또는 서비스 제공 종료까지 처리합니다. 운영자 보유 암호화 복구점은 생성일부터 최대 30일 보관합니다. 공급자 시스템 로그는 적용되는 DPA와 표준 보유 일정에 따라 처리되며, 공개된 최대치는 최대 365일입니다.",
      "Google 개인 Gmail SMTP는 이메일 OTP 및 비밀번호 재설정 메일의 수신 주소와 본문을 처리합니다. Google은 소비자 Gmail의 처리 국가를 특정하지 않고, 해당 메일 데이터의 사업자 처리 보유기간도 고정 일수로 공개하지 않습니다. 이메일 공급자 변경이 완료되기 전까지 이 경로가 유지됩니다.",
    ],
  },
  {
    title: "7. 회원 탈퇴 및 개인정보 삭제",
    items: [
      "회원 탈퇴는 3254lee@naver.com으로 이메일 신청할 수 있습니다.",
      "이메일 제목은 LIKE TURTLE 회원 탈퇴 문의로 작성하고 가입 이메일 주소와 탈퇴 의사를 기재해 주세요. 비밀번호는 보내지 마세요.",
      "운영자는 계정 소유 여부를 확인한 후 회원 탈퇴 절차를 진행합니다.",
      "운영자는 가입 이메일 주소와 탈퇴 의사를 확인한 뒤 회원 탈퇴를 수동으로 처리합니다.",
      "탈퇴 회원이 작성한 게시글과 댓글을 삭제합니다. 해당 게시글에 달린 다른 회원의 댓글과 답글, 삭제 대상 댓글 아래의 답글도 함께 삭제합니다. 무관한 다른 회원의 게시글·댓글·성장일기·사진과 미연결 사진은 보존합니다.",
      "회원 식별정보와 연결된 GAMELOG 리뷰도 계정 삭제에 따라 삭제됩니다.",
      
      "관련 데이터와 사진 파일을 정리한 후 회원 계정을 삭제합니다.",
      "다만 관련 법령에 따라 보존해야 하는 정보는 필요한 범위에서 별도로 보존합니다.",
    ],
  },
  {
    title: "8. 개인정보의 파기 방법",
    items: [
      "개인정보가 불필요하게 되었을 때에는 관련 법령에 따라 지체 없이 파기합니다.",
      "데이터베이스의 개인정보 기록을 삭제하고 관련 사진은 파일 저장소에서 삭제합니다.",
      "전자적 개인정보는 복구 또는 재생되지 않도록 적절한 방법으로 파기합니다.",
      "백업은 별도 접근통제된 암호화 저장소에 보관하며 복구점별 보존기간이 끝나면 파기합니다.",
      "법령에 따라 보존하는 개인정보는 다른 정보와 구분하여 관리하고 보존 기간이 끝나면 파기합니다.",
    ],
  },
  {
    title: "9. 이용자의 권리 및 행사 방법",
    items: [
      "이용자는 관련 법령에 따라 자신의 개인정보에 대한 열람, 정정·삭제, 처리정지 및 동의 철회 등을 요청할 수 있습니다.",
      "개인정보에 관한 요청은 운영자 이메일로 접수하며, 필요한 본인 확인 후 관련 법령에서 정한 절차에 따라 처리합니다.",
      "법정대리인은 관련 법령에서 정한 방법에 따라 정보주체의 권리를 행사할 수 있습니다.",
      "서비스 이용에 필수적인 개인정보의 처리를 중단하는 경우 회원 기능 이용이 제한될 수 있습니다.",
    ],
  },
  {
    title: "10. 개인정보의 안전성 확보 조치",
    items: [
      "회원 인증 및 회원별 데이터 접근 권한을 적용합니다.",
      "데이터베이스에는 행 수준 보안(RLS) 정책을 적용하고 파일 저장소에는 접근 권한 정책을 적용합니다.",
      "커뮤니티 관리를 위한 관리자 삭제 권한은 지정된 운영자 계정에 부여합니다.",
      "운영자는 개인정보 접근 권한과 서비스 보안 설정을 관리하고 필요한 보호조치를 점검합니다.",
    ],
  },
  {
    title: "11. 브라우저 저장정보 및 접속기록",
    items: [
      "로그인 상태 유지에 필요한 인증정보가 브라우저에 저장될 수 있습니다.",
      "커뮤니티 게시글의 중복 조회를 줄이기 위해 게시글별 최근 조회 시점을 브라우저의 로컬 저장소에 기록합니다.",
      "이용자는 브라우저 설정에서 사이트 데이터와 쿠키 등을 삭제할 수 있습니다. 삭제 시 로그인 상태 유지 등 일부 기능이 제한될 수 있습니다.",
      "Vercel Web Analytics를 사용하지 않습니다. 웹사이트 제공 과정에서 Vercel은 IP 주소, IP에서 추정한 도시·국가, 기기·브라우저 정보, 요청 시각·경로, 서버 로그와 진단 정보를 자체 시스템 정보로 수집할 수 있습니다. Vercel은 이를 서비스 운영·보안·부정 이용 방지에 사용하며 미국과 기타 서비스 운영 지역에서 처리할 수 있다고 안내합니다. 구체적인 고정 최대 보유기간은 공개하지 않고 필요한 최소기간 동안 보유한다고 안내합니다.",
    ],
  },
  {
    title: "12. 개인정보 보호 담당자 및 권리구제",
    items: [
      "운영 형태: 개인 운영",
      "개인정보 보호 담당자 표시명: LIKE TURTLE 운영자",
      "문의 이메일: 3254lee@naver.com",
      "개인정보 문의, 권리 행사 및 회원 탈퇴 신청은 위 이메일을 통해 접수합니다.",
      "개인정보 침해와 관련한 상담은 개인정보침해 신고센터(국번 없이 118, privacy.kisa.or.kr) 또는 개인정보분쟁조정위원회(kopico.go.kr)를 이용할 수 있습니다.",
    ],
  },
  {
    title: "13. 개인정보처리방침 변경",
    items: [
      "개인정보처리방침의 변경 내용과 적용일은 웹사이트를 통해 공개합니다.",
      "관련 법령에 따라 별도의 고지 또는 동의가 필요한 경우 해당 절차를 진행합니다.",
      `문서 버전: ${policyVersion}`,
    ],
  },
];

export const metadata: Metadata = {
  title: "개인정보처리방침",
  alternates: { canonical: "/privacy" },
};

export default function PrivacyPage() {
  const mailto =
    `mailto:${email}?subject=` +
    encodeURIComponent("LIKE TURTLE 개인정보 및 회원 탈퇴 문의");

  return (
    <main className="container-site min-w-0 pb-28 pt-7 text-[#405a46] md:pb-24 md:pt-12">
      <div className="mx-auto max-w-4xl">
        <Link
          href="/"
          className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-[#668b6c]"
        >
          <ArrowLeft size={17} />
          홈으로 돌아가기
        </Link>

        <header className="mt-5 rounded-[24px] bg-[#eaf2e4] px-5 py-9 sm:rounded-[28px] sm:px-9 sm:py-12">
          <div className="flex items-center gap-2 text-[#668b6c]">
            <ShieldCheck size={23} />
            <span className="text-xs font-bold tracking-widest">
              PRIVACY POLICY
            </span>
          </div>

          <h1 className="font-hand mt-5 text-3xl font-bold sm:text-4xl">
            개인정보처리방침
          </h1>

          <p className="mt-4 break-keep text-sm leading-7 text-[#718573]">
            회원의 개인정보를 안전하게 보호하고,
            이용자의 권리를 존중합니다.
          </p>

          <p className="mt-3 text-xs text-[#829482]">
            문서 버전: {policyVersion}
          </p>
        </header>

        <div className="mt-6 rounded-[24px] border border-[#e3e9df] bg-white px-5 py-3 shadow-sm sm:px-9 sm:py-5">
          {sections.map((section) => (
            <section
              key={section.title}
              className="border-b border-[#edf0e9] py-6 last:border-b-0"
            >
              <h2 className="break-keep text-lg font-bold sm:text-xl">
                {section.title}
              </h2>

              <div className="mt-4 space-y-3">
                {section.items.map((item) => (
                  <p
                    key={item}
                    className="break-words text-[13px] leading-7 text-[#718573] sm:text-sm"
                  >
                    {item}
                  </p>
                ))}
              </div>
            </section>
          ))}
        </div>

        <div className="mt-6 rounded-2xl border border-[#e3e9df] bg-white p-5">
          <h2 className="text-sm font-bold">
            외부 서비스 개인정보 관련 안내
          </h2>

          <div className="mt-3 flex flex-col gap-3 text-xs font-semibold text-[#668b6c]">
            <a
              href="https://supabase.com/legal/privacy-resources/data-residency-and-transfers-faq"
              target="_blank"
              rel="noopener noreferrer"
              className="underline"
            >
              Supabase 데이터 저장 및 이전 안내
            </a>

            <a
              href="https://vercel.com/legal/privacy-policy"
              target="_blank"
              rel="noopener noreferrer"
              className="underline"
            >
              Vercel 개인정보 보호정책
            </a>
          </div>
        </div>

        <div className="mt-8 flex flex-col items-center gap-3">
          <a
            href={mailto}
            className="inline-flex min-h-11 items-center gap-2 rounded-full bg-[#668b6c] px-6 py-3 text-sm font-bold text-white hover:bg-[#527558]"
          >
            <Mail size={17} />
            개인정보 및 회원 탈퇴 문의
          </a>

          <Link
            href="/terms"
            className="text-xs font-semibold text-[#668b6c] hover:underline"
          >
            이용약관 보기
          </Link>

          <div className="flex items-center gap-2 text-xs text-[#829482]">
            <Turtle size={18} />
            LIKE TURTLE · 거북이처럼
          </div>
        </div>
      </div>
    </main>
  );
}

