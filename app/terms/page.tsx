import Link from "next/link";

export const metadata = {
  title: "이용약관 | 거북이처럼 (LIKE TURTLE)",
};

const sections = [
  {
    title: "제1조 목적",
    paragraphs: ["이 약관은 거북이처럼(LIKE TURTLE, 이하 “서비스”)의 이용 조건과 운영자 및 이용자의 권리와 의무를 정합니다."],
  },
  {
    title: "제2조 서비스와 이용료",
    paragraphs: ["서비스는 거북이 사육정보, 거북이 커뮤니티, 반려 거북이 성장 기록과 사진, 회원 계정 기능을 제공합니다. 서비스는 무료로 이용할 수 있으며, 일부 기능은 로그인해야 사용할 수 있습니다."],
  },
  {
    title: "제3조 회원가입과 계정",
    paragraphs: [
      "회원가입에는 이메일 주소, 닉네임, 비밀번호가 필요하며 이메일 인증을 완료해야 합니다. 비밀번호는 운영자에게 이메일로 보내지 마십시오.",
      "가입 연령 제한은 없습니다. 만 14세 미만 아동의 개인정보를 처리할 때 법정대리인 동의가 필요한 경우에는 관계 법령에 따른 동의가 확인되어야 합니다.",
      "회원은 계정과 인증정보를 안전하게 관리하고 다른 사람의 계정을 사용하거나 계정을 다른 사람에게 이용하게 해서는 안 됩니다.",
    ],
  },
  {
    title: "제4조 이용자의 의무",
    paragraphs: ["회원은 관계 법령과 이 약관을 지켜야 합니다. 다른 사람의 권리나 개인정보를 침해하는 행위, 불법 거래나 동물학대를 조장하는 행위, 괴롭힘·명예훼손, 광고성 게시물의 반복 등록, 허위정보 유포, 서비스 운영을 방해하는 행위를 해서는 안 됩니다."],
  },
  {
    title: "제5조 게시물·댓글·사진",
    paragraphs: [
      "게시물, 댓글, 사진 등 회원이 작성한 콘텐츠에 관한 권리는 관계 법령에 따릅니다. 회원은 해당 콘텐츠를 게시할 권리가 있어야 합니다.",
      "커뮤니티에 게시한 콘텐츠는 공개될 수 있습니다. 본인이나 다른 사람의 개인정보를 공개 게시물에 포함하지 마십시오. 성장 기록과 사진은 회원별 접근 권한으로 보호되며, 사진은 권한이 있는 이용자에게 제한된 시간 동안 제공될 수 있습니다.",
      "회원은 서비스에서 제공하는 기능을 이용해 자신이 작성한 콘텐츠를 삭제할 수 있습니다. 회원 탈퇴가 처리되면 회원 계정과 그 회원에게 연결된 콘텐츠 및 사진이 삭제됩니다. 다른 회원의 독립적인 콘텐츠는 삭제 대상에 포함되지 않습니다.",
    ],
  },
  {
    title: "제6조 게시물 관리와 운영 조치",
    paragraphs: ["운영자는 법령 위반, 다른 사람의 권리 침해 또는 서비스 운영 규칙 위반이 확인된 게시물과 댓글에 대해 삭제 등 필요한 조치를 할 수 있습니다. 게시물 관리에 관한 문의는 3254lee@naver.com으로 접수할 수 있습니다."],
  },
  {
    title: "제7조 회원 탈퇴",
    paragraphs: ["회원은 3254lee@naver.com으로 탈퇴를 신청할 수 있습니다. 이메일 제목에 “LIKE TURTLE 회원 탈퇴 문의”라고 적고 가입 이메일 주소와 탈퇴 의사를 알려 주세요. 운영자는 계정 소유 여부를 확인한 뒤 관련 개인정보와 계정 삭제 절차를 진행합니다. 회원이 작성한 게시물, 댓글, 좋아요, 성장일기, 거북이 정보와 관련 사진을 삭제하며, 법령상 보존해야 하는 정보는 필요한 범위에서 별도로 보관합니다. 이메일에 비밀번호나 인증코드를 포함하지 마십시오."],
  },
  {
    title: "제8조 사육정보",
    paragraphs: ["서비스의 사육정보는 일반적인 정보 제공을 위한 것입니다. 적절한 사육 방법은 거북이의 종과 건강 상태, 사육 환경에 따라 달라질 수 있습니다. 질병이나 응급 증상이 있으면 수의사 등 전문가에게 문의하십시오."],
  },
  {
    title: "제9조 서비스 변경과 중단",
    paragraphs: ["유지보수, 보안, 장애 또는 불가피한 사유로 서비스의 일부가 변경되거나 일시 중단될 수 있습니다. 중요한 변경이나 종료는 서비스에서 확인할 수 있는 방법으로 안내합니다."],
  },
  {
    title: "제10조 책임과 분쟁",
    paragraphs: ["운영자와 회원은 관계 법령에 따른 책임을 부담합니다. 이 약관은 법령이 보장하는 회원의 권리를 제한하거나 운영자의 고의 또는 과실에 대한 책임을 일률적으로 면제하지 않습니다. 분쟁은 관계 법령이 정한 절차에 따릅니다."],
  },
  {
    title: "제11조 약관 변경",
    paragraphs: ["약관을 변경하는 경우 변경 내용과 시행일을 서비스에서 알립니다. 회원에게 불리한 중요한 변경은 관계 법령에 따른 고지 및 동의 절차를 거칩니다."],
  },
  {
    title: "제12조 운영자와 문의",
    paragraphs: ["서비스명: 거북이처럼 (LIKE TURTLE)", "운영자: 이왕섭", "문의 이메일: 3254lee@naver.com"],
  },
];

export default function PolicyPage() {
  return (
    <main className="container-site min-w-0 pb-28 pt-7 text-[#405a46] md:pb-24 md:pt-12">
      <div className="mx-auto max-w-4xl">
        <Link href="/" className="inline-flex min-h-11 items-center text-sm font-semibold text-[#668b6c] hover:underline">
          홈으로 돌아가기
        </Link>
        <header className="mt-5 rounded-[24px] bg-[#eaf2e4] px-5 py-8 sm:rounded-[28px] sm:px-9 sm:py-10">
          <h1 className="text-2xl font-bold sm:text-3xl">거북이처럼 이용약관</h1>
          <p className="mt-3 text-sm text-[#718573]">무료 거북이 전문 커뮤니티 서비스 이용에 관한 약관입니다.</p>
        </header>
        <article className="mt-6 space-y-8 rounded-[24px] border border-[#e3e9df] bg-white p-5 shadow-sm sm:p-9">
          {sections.map((section) => (
            <section key={section.title}>
              <h2 className="text-lg font-bold text-[#405a46]">{section.title}</h2>
              <div className="mt-3 space-y-3 text-sm leading-7 text-[#526b58] sm:text-base">
                {section.paragraphs.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
              </div>
            </section>
          ))}
        </article>
        <nav aria-label="정책 문서" className="mt-6 flex flex-wrap gap-5 text-sm font-semibold text-[#668b6c]">
          <Link href="/terms" className="inline-flex min-h-11 items-center hover:underline">이용약관</Link>
          <Link href="/privacy" className="inline-flex min-h-11 items-center hover:underline">개인정보처리방침</Link>
        </nav>
      </div>
    </main>
  );
}
