import Link from "next/link";

export const metadata = {
  title: "이용약관 | 거북이처럼 (LIKE TURTLE)",
  description: "거북이처럼 서비스 이용약관",
  alternates: { canonical: "https://liketurtle.co.kr/terms" },
  openGraph: {
    title: "이용약관 | 거북이처럼 (LIKE TURTLE)",
    description: "거북이처럼 서비스 이용약관",
    url: "https://liketurtle.co.kr/terms",
    siteName: "LIKE TURTLE",
    locale: "ko_KR",
    type: "website",
  },
};

const sections = [
  ["제1조 목적", "이 약관은 거북이처럼(LIKE TURTLE, 이하 “서비스”)의 이용 조건과 운영자 및 이용자의 권리·의무를 정합니다."],
  ["제2조 서비스와 이용료", "서비스는 거북이 사육정보, 커뮤니티, 반려 거북이 정보와 성장 기록, 사진 및 회원 계정 기능을 제공합니다. 서비스 이용료는 없습니다. 일부 기능은 로그인해야 이용할 수 있습니다."],
  ["제3조 회원가입과 계정", "회원가입과 로그인에는 이메일 주소, 닉네임 및 인증정보가 사용됩니다. 이메일 확인 코드는 8자리로 발송될 수 있습니다. 비밀번호와 인증 코드를 다른 사람에게 알려주거나 운영자에게 이메일로 보내지 마십시오. 가입자는 만 14세 이상이어야 합니다. 현재 운영 중인 가입 화면에서 연령 자기 확인과 서버 측 연령 제한이 적용되는 것은 확인되지 않았습니다. 생년월일이나 법정대리인 정보는 가입 화면에서 입력받지 않습니다."],
  ["제4조 이용자의 의무", "회원은 관계 법령과 이 약관을 지켜야 합니다. 다른 사람의 권리나 개인정보를 침해하는 행위, 괴롭힘·명예훼손, 불법 거래나 동물학대를 조장하는 행위, 광고성 게시물의 반복 등록, 허위정보 유포 및 서비스 운영 방해를 해서는 안 됩니다."],
  ["제5조 게시물·댓글·사진", "회원은 자신이 게시하는 글, 댓글과 사진을 게시할 권리가 있어야 합니다. 커뮤니티 게시물과 댓글은 공개될 수 있으므로 본인이나 다른 사람의 개인정보를 포함하지 않도록 주의해 주세요. 회원은 서비스 기능을 이용해 작성한 콘텐츠를 삭제할 수 있습니다."],
  ["제6조 게시물 관리", "운영자는 법령 위반, 다른 사람의 권리 침해 또는 서비스 이용 규칙 위반이 확인된 콘텐츠에 대해 필요한 조치를 할 수 있습니다. 관련 문의는 3254lee@naver.com으로 접수할 수 있습니다."],
  ["제7조 회원 탈퇴", "회원 탈퇴는 3254lee@naver.com으로 신청해 주세요. 이메일 제목에 “LIKE TURTLE 회원 탈퇴”를 적고 가입 이메일 주소와 탈퇴 의사를 알려주십시오. 비밀번호나 인증 코드는 보내지 마십시오. 운영자가 계정 소유 여부를 확인한 후 수동으로 처리합니다. 탈퇴 처리 시 해당 회원의 개인정보와 게시물·댓글·사진 등 관련 데이터를 삭제합니다. 법령상 보존 의무가 적용되는 정보는 해당 범위에서 분리 보관합니다."],
  ["제8조 사육정보", "서비스의 사육정보는 일반적인 정보 제공을 위한 것이며 거북이의 종, 건강 상태와 사육 환경에 따라 적용이 다를 수 있습니다. 질병이나 응급 증상이 있으면 수의사 등 전문가에게 문의하십시오."],
  ["제9조 서비스 변경과 중단", "유지보수, 보안, 장애 또는 불가피한 사유로 서비스 일부가 변경되거나 일시 중단될 수 있습니다. 중요한 변경이나 종료는 서비스에서 안내합니다."],
  ["제10조 책임과 분쟁", "운영자와 회원은 관계 법령에 따른 책임을 부담합니다. 이 약관은 관계 법령에 따라 보장되는 권리를 제한하지 않습니다. 분쟁은 관계 법령이 정한 절차에 따릅니다."],
  ["제11조 약관 변경", "약관이 변경되면 변경 내용과 시행일을 서비스에서 공개합니다. 중요한 변경은 관계 법령에 따른 고지 절차를 따릅니다."],
  ["제12조 운영자와 문의", "서비스명: 거북이처럼 (LIKE TURTLE) / 운영자: 이왕섭 / 문의·탈퇴 신청: 3254lee@naver.com"],
];

export default function TermsPage() {
  return (
    <main className="container-site min-w-0 pb-28 pt-7 text-[#405a46] md:pb-24 md:pt-12">
      <div className="mx-auto max-w-4xl">
        <Link href="/" className="inline-flex min-h-11 items-center text-sm font-semibold text-[#668b6c] hover:underline">홈으로 돌아가기</Link>
        <header className="mt-5 rounded-[24px] bg-[#eaf2e4] px-5 py-8 sm:px-9 sm:py-10">
          <h1 className="text-2xl font-bold sm:text-3xl">거북이처럼 이용약관</h1>
          <p className="mt-3 text-sm text-[#718573]">시행일: 2026년 12월 11일</p>
        </header>
        <article className="mt-6 space-y-8 rounded-[24px] border border-[#e3e9df] bg-white p-5 shadow-sm sm:p-9">
          {sections.map(([title, text]) => <section key={title}><h2 className="text-lg font-bold">{title}</h2><p className="mt-3 text-sm leading-7 text-[#526b58] sm:text-base">{text}</p></section>)}
        </article>
        <nav aria-label="정책 문서" className="mt-6 flex flex-wrap gap-5 text-sm font-semibold text-[#668b6c]">
          <Link href="/terms" className="inline-flex min-h-11 items-center hover:underline">이용약관</Link>
          <Link href="/privacy" className="inline-flex min-h-11 items-center hover:underline">개인정보처리방침</Link>
        </nav>
      </div>
    </main>
  );
}
