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
  ["3. 가입 연령 정보", "서비스 가입 대상은 만 14세 이상입니다. 현재 운영 중인 가입 화면에서 생년월일이나 법정대리인 정보를 입력받지 않으며, 연령 자기 확인과 서버 측 연령 제한이 적용되는 것은 확인되지 않았습니다. 따라서 이 방침은 그러한 확인 절차가 이미 적용된다고 표시하지 않습니다."],
  ["4. 보유기간과 삭제", "회원 계정과 회원이 입력한 정보는 계정 이용 중 처리하며, 탈퇴가 수동 처리되면 해당 회원의 개인정보와 게시물·댓글·사진 등 연결된 데이터를 삭제합니다. 법령상 보존 의무가 적용되는 정보는 필요한 범위에서 분리 보관합니다. 문의 이메일은 문의 처리에 필요한 기간 동안 보관합니다. 암호화된 운영 백업도 복구를 위해 생성될 수 있으나, 현재 백업 사본별 최대 보유기간과 만료 후 삭제 시점을 확인하지 못했으므로 특정 일수를 약속하지 않습니다."],
  ["5. 공개와 접근 권한", "커뮤니티 글과 댓글 등 공개 기능에 게시한 콘텐츠는 다른 이용자에게 표시될 수 있습니다. 성장 기록 및 회원 전용 자료는 접근 권한에 따라 제공됩니다. 공개 게시물에 본인 또는 다른 사람의 민감한 개인정보를 입력하지 마십시오."],
  ["6. 개인정보 처리 업무와 처리 위치", "Supabase는 회원 인증, 데이터베이스와 사진 저장 기능에 사용되며 운영 데이터베이스 리전은 대한민국 서울입니다. Vercel은 웹사이트 호스팅과 요청 처리를 제공하며 운영 서버 함수 리전은 미국( iad1 )으로 확인되어 해당 요청 정보가 국외에서 처리될 수 있습니다. Gmail SMTP는 이메일 인증 메시지 발송에 사용되며 수신 주소와 메시지 내용이 전달됩니다. Gmail의 실제 처리 국가 및 보유기간은 확인되지 않았습니다. 현재 운영 화면에서 Google OAuth 신규 가입은 확인되지 않았습니다."],
  ["7. 브라우저 저장과 자동 수집", "로그인 유지와 서비스 기능 제공을 위해 브라우저에 인증 정보와 로컬 저장소 값이 저장될 수 있습니다. 접속 과정의 요청·오류 정보는 호스팅 및 서비스 운영을 위해 처리될 수 있습니다. 브라우저 설정에서 저장을 제한하면 로그인이나 일부 기능이 동작하지 않을 수 있습니다."],
  ["8. 정보주체의 권리", "정보주체는 관계 법령에 따른 개인정보 열람·정정·삭제·처리정지 등 권리를 행사할 수 있습니다. 요청은 3254lee@naver.com으로 보내 주세요. 요청자의 본인 여부를 확인하는 데 필요한 최소한의 정보를 요청할 수 있습니다."],
  ["9. 안전한 관리", "운영자는 인증, 권한 관리와 데이터 접근 제한 등 개인정보를 안전하게 관리하기 위한 조치를 적용합니다. 사진과 계정 자료의 접근은 서비스 기능 및 계정 권한에 따라 제한됩니다."],
  ["10. 시행일", "이 개인정보처리방침은 2026년 12월 11일부터 적용합니다. 변경 내용과 시행일은 서비스에 공개합니다."],
];

export default function PrivacyPage() {
  return (
    <main className="container-site min-w-0 pb-28 pt-7 text-[#405a46] md:pb-24 md:pt-12">
      <div className="mx-auto max-w-4xl">
        <Link href="/" className="inline-flex min-h-11 items-center text-sm font-semibold text-[#668b6c] hover:underline">홈으로 돌아가기</Link>
        <header className="mt-5 rounded-[24px] bg-[#eaf2e4] px-5 py-8 sm:px-9 sm:py-10">
          <h1 className="text-2xl font-bold sm:text-3xl">거북이처럼 개인정보처리방침</h1>
          <p className="mt-3 text-sm text-[#718573]">시행일: 2026년 12월 11일</p>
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
