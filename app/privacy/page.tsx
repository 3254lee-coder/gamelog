import Link from "next/link";

export const metadata = {
  title: "개인정보처리방침 | 거북이처럼 (LIKE TURTLE)",
  description: "거북이처럼 개인정보 처리 안내",
  alternates: { canonical: "https://liketurtle.co.kr/privacy" },
  openGraph: {
    title: "개인정보처리방침 | 거북이처럼 (LIKE TURTLE)",
    description: "거북이처럼 개인정보 처리 안내",
    url: "https://liketurtle.co.kr/privacy",
    siteName: "LIKE TURTLE",
    locale: "ko_KR",
    type: "website",
  },
};

const sections = [
  ["1. 개인정보 처리자와 문의", "거북이처럼의 운영자이자 개인정보 처리자는 이왕섭입니다. 개인정보 열람·정정·삭제 요청, 처리 관련 문의 및 회원 탈퇴 신청은 3254lee@naver.com으로 보내 주세요. 비밀번호나 이메일 인증 코드는 보내지 마십시오."],
  ["2. 처리하는 정보와 목적", "회원 가입·인증·계정 관리를 위해 이메일 주소, 닉네임, 계정 식별자, 인증 상태와 관련 기록을 처리합니다. 게시물·댓글·사진·좋아요와 작성자 식별정보는 커뮤니티 기능과 운영을 위해 처리합니다. 거북이 이름·종류·측정값·메모와 사진은 회원이 입력한 거북이 정보와 성장 기록을 제공하기 위해 처리합니다. 신고·차단 정보는 이용자 보호와 콘텐츠 관리에 사용됩니다. 문의 이메일의 주소와 본문은 문의에 답변하기 위해 사용됩니다. 서비스 보안·오류 대응 과정에서 요청 시각, 요청 경로, 브라우저·기기 정보와 오류 기록이 생성될 수 있습니다."],
  ["3. 가입 연령 정보", "서비스 가입 대상은 만 14세 이상입니다. 가입 화면에서 만 14세 이상임을 확인하고, Supabase 서버 측 가입 절차에서도 연령 조건을 검증합니다. 생년월일, 신분증 사본 및 법정대리인 정보는 수집하지 않습니다."],
  ["4. 보유기간과 삭제", "회원 계정과 회원이 입력한 정보는 계정 이용 중 처리하며, 탈퇴가 수동 처리되면 해당 회원의 개인정보와 게시물·댓글·사진 등 연결된 데이터를 삭제합니다. 법령상 보존 의무가 적용되는 정보는 필요한 범위에서 분리 보관합니다. 문의 이메일은 접수일로부터 최대 30일 보관 후 삭제합니다. 운영 복구용 암호화 백업은 생성일부터 최대 30일 보관하며, 백업 복구 시 이미 처리된 탈퇴·삭제 요청을 다시 반영합니다."],
  ["5. 공개와 접근 권한", "커뮤니티 글과 댓글 등 공개 기능에 게시한 콘텐츠는 다른 이용자에게 표시될 수 있습니다. 성장 기록 및 회원 전용 자료는 접근 권한에 따라 제공됩니다. 공개 게시물에 본인 또는 다른 사람의 민감한 개인정보를 입력하지 마십시오."],
  ["6. 개인정보 처리 업무와 처리 위치", "Supabase, Inc.(privacy@supabase.com)는 회원 인증, 데이터베이스, 사진 저장과 가입 연령 확인 기능을 제공합니다. 운영 데이터베이스는 대한민국 서울 리전에 있습니다. 회원 이메일·계정 식별자·프로필·게시물·댓글·사진과 인증 및 가입 확인 기록은 이 서비스를 위해 처리됩니다. Supabase의 운영·지원 과정에서는 시스템 로그와 지원 정보가 미국, 싱가포르, 헝가리 등 현재 하위처리자 목록의 국가에서 처리될 수 있으며, 서비스 이용 및 요청 때 보안 연결과 Supabase 서비스 시스템을 통해 전달됩니다. Supabase의 DPA는 시스템 로그를 최대 365일 보유할 수 있다고 정합니다. 해당 국외 처리를 거부하면 회원 인증과 데이터 저장 등 회원 기능을 이용할 수 없습니다. Resend를 제공하는 Plus Five Five, Inc.(support@resend.com)는 가입 확인과 비밀번호 재설정 이메일을 발송합니다. 이메일 주소, 8자리 인증 코드 또는 링크가 포함된 메일 내용과 발송 로그가 인증 메일 요청 때 SMTP 보안 연결을 통해 미국의 Resend 저장 환경으로 전달되며, 발송 리전은 일본 도쿄입니다. 무료 플랜의 이메일과 로그는 계정 이용 중 최대 30일 보유되고, 계정 종료 후 DPA에 따라 남은 고객 데이터는 최대 90일 안에 삭제됩니다. 이 국외 처리를 거부하면 이메일 가입 인증과 비밀번호 재설정 메일을 받을 수 없습니다. Netlify, Inc.(privacy@netlify.com)는 웹사이트 호스팅과 콘텐츠 전달을 제공합니다. 페이지 요청 때 접속 IP, 요청 시각과 경로, 브라우저·기기 정보가 Netlify의 글로벌 CDN 및 서버 처리 경로로 전달되어 페이지 제공, 보안과 오류 대응에 사용됩니다. Next.js 서버리스 처리의 무료 기본 리전은 미국 오하이오이며 CDN 요청은 글로벌 네트워크에서 처리될 수 있습니다. 현재 제공자 목록에는 AWS(미국) 및 NS1(미국·글로벌) 등이 포함되어 있고 세부 하위처리자와 처리 국가는 Netlify Trust Center의 최신 목록을 따릅니다. Netlify의 Data Processing Agreement는 Self-Serve Subscription Agreement의 일부로 적용되며 처리 목적 제한, 보안 및 하위처리자 보호조항을 포함합니다. 무료 플랜의 함수 로그는 최소 24시간 보관되고 관측 화면은 최근 24시간 범위를 제공합니다. Netlify DPA의 보안 로그는 온라인 90일 및 오프라인 1년 보관되며, 방문 요청 로그의 최대 보유기간은 공개 문서에서 확인되지 않았습니다. Vercel Analytics와 Netlify Analytics는 사용하지 않습니다. 호스팅 전달을 거부하면 사이트 페이지에 접속할 수 없고, 해당 국외 처리를 원하지 않는 경우 사이트를 이용하지 않거나 운영자에게 3254lee@naver.com으로 연락할 수 있습니다. Google OAuth를 선택하면 Google 계정 이메일과 기본 프로필(openid, email, profile)을 로그인에 사용하며 Gmail·Drive 권한은 요청하지 않습니다."],
  ["7. 브라우저 저장과 자동 수집", "로그인 유지와 서비스 기능 제공을 위해 브라우저에 인증 정보와 로컬 저장소 값이 저장될 수 있습니다. 접속 과정의 요청·오류 정보는 호스팅 및 서비스 운영을 위해 처리될 수 있습니다. 브라우저 설정에서 저장을 제한하면 로그인이나 일부 기능이 동작하지 않을 수 있습니다."],
  ["8. 정보주체의 권리", "정보주체는 관계 법령에 따른 개인정보 열람·정정·삭제·처리정지 등 권리를 행사할 수 있습니다. 요청은 3254lee@naver.com으로 보내 주세요. 요청자의 본인 여부를 확인하는 데 필요한 최소한의 정보를 요청할 수 있습니다."],
  ["9. 안전한 관리", "운영자는 인증, 권한 관리와 데이터 접근 제한 등 개인정보를 안전하게 관리하기 위한 조치를 적용합니다. 사진과 계정 자료의 접근은 서비스 기능 및 계정 권한에 따라 제한됩니다."],
  ["10. 시행일", "이 개인정보처리방침은 2026년 12월 16일부터 적용합니다. 변경 내용과 시행일은 서비스에 공개합니다."],
];

export default function PrivacyPage() {
  return (
    <main className="container-site min-w-0 pb-28 pt-7 text-[#405a46] md:pb-24 md:pt-12">
      <div className="mx-auto max-w-4xl">
        <Link href="/" className="inline-flex min-h-11 items-center text-sm font-semibold text-[#668b6c] hover:underline">홈으로 돌아가기</Link>
        <header className="mt-5 rounded-[24px] bg-[#eaf2e4] px-5 py-8 sm:px-9 sm:py-10">
          <h1 className="text-2xl font-bold sm:text-3xl">거북이처럼 개인정보처리방침</h1>
          <p className="mt-3 text-sm text-[#718573]">시행일: 2026년 12월 16일</p>
        </header>
        <article className="mt-6 space-y-8 rounded-[24px] border border-[#e3e9df] bg-white p-5 shadow-sm sm:p-9">
          {sections.map(([title, text]) => <section key={title}><h2 className="text-lg font-bold">{title}</h2><p className="mt-3 text-sm leading-7 text-[#526b58] sm:text-base">{text}</p></section>)}
        </article>
        <nav aria-label="정책 문서" className="mt-6 flex flex-wrap gap-5 text-sm font-semibold text-[#668b6c]">
          <Link href="/privacy" className="inline-flex min-h-11 items-center hover:underline">개인정보처리방침</Link>
          <Link href="/terms" className="inline-flex min-h-11 items-center hover:underline">이용약관</Link>
        </nav>
      </div>
    </main>
  );
}
