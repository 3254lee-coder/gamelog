import Link from "next/link";

export const metadata = {
  title: "개인정보처리방침 | 거북이처럼 (LIKE TURTLE)",
};

const sections = [
  {
    title: "1. 개인정보 처리자와 문의",
    paragraphs: [
      "거북이처럼의 개인정보 처리자는 운영자 이왕섭입니다. 개인정보에 관한 문의, 열람·정정·삭제 등 권리 행사와 탈퇴 요청은 3254lee@naver.com으로 연락해 주세요.",
      "개인정보 보호 및 관련 문의 담당자: 이왕섭",
    ],
  },
  {
    title: "2. 처리하는 개인정보와 이용 목적",
    bullets: [
      ["회원가입·로그인·계정 관리", "가입 과정에서는 이메일 주소, 닉네임, 계정 식별정보, 인증 상태 및 관련 시각을 회원 계정 생성과 관리에 이용합니다. 현재 가입 화면에서는 생년월일이나 법정대리인 정보를 입력받지 않습니다. 비밀번호 원문은 운영자가 열람하지 않습니다."],
      ["커뮤니티 이용", "게시물, 댓글, 사진, 좋아요, 작성자 계정 식별정보와 작성·수정 시각을 게시·댓글·반응 기능 제공 및 운영에 이용합니다. 회원이 작성하는 리뷰나 평가 콘텐츠도 서비스 내 게시 기능을 통해 처리될 수 있습니다."],
      ["거북이 기록과 성장일기", "거북이 이름, 종류, 생일·입양일, 측정일, 체중, 등갑 길이, 메모와 사진을 거북이 정보 및 성장 기록 제공에 이용합니다."],
      ["신고·차단과 서비스 보호", "신고·차단 대상 식별정보, 신고 내용과 시각 및 서비스 운영에 필요한 기록을 신고 처리, 이용자 보호와 서비스 보안에 이용합니다."],
      ["문의와 권리 행사", "문의자가 이메일에 기재한 주소와 문의 내용을 답변하고 요청을 처리하는 데 이용합니다."],
      ["서비스 제공과 오류 대응", "호스팅·인증·분석 과정에서 접속 시각, 요청 경로, 브라우저·기기 정보, 접속 관련 정보와 오류 기록이 처리될 수 있습니다."],
    ],
  },
  {
    title: "3. 보유기간과 파기",
    paragraphs: [
      "회원 계정과 회원이 제공한 자료는 회원 탈퇴 또는 삭제 요청이 처리될 때까지 보유한 뒤 삭제합니다. 회원 콘텐츠는 회원이 삭제하거나 탈퇴 처리가 완료될 때 삭제합니다. 탈퇴 요청을 안전하게 처리하는 데 필요한 최소 기록은 처리 목적을 달성한 뒤 파기합니다. 관계 법령에 따라 보존해야 하는 정보는 해당 근거와 기간 동안 다른 정보와 분리해 보관합니다.",
      "일반 문의 이메일과 문의 내용은 문의 처리가 끝난 날부터 최대 30일 보관한 뒤 삭제합니다.",
      "복구용 백업은 운영 정책상 최대 30일 보관을 기준으로 합니다. 현재 모든 백업 사본과 외부 사업자의 내부 사본이 이 기간 안에 실제로 자동 삭제되는지는 확인되지 않았으므로, 실제 최종 삭제 시점은 이 방침만으로 보장하지 않습니다.",
      "정보가 불필요해지거나 보유기간이 끝나면 복구할 수 없도록 삭제합니다. 전자 파일은 복구가 어렵도록 삭제하고, 종이 문서는 분쇄하거나 소각합니다.",
    ],
  },
  {
    title: "4. 공개 콘텐츠와 접근 권한",
    paragraphs: [
      "커뮤니티 게시물과 댓글, 회원이 작성한 리뷰·평가 콘텐츠는 공개 설정과 서비스 기능에 따라 다른 이용자에게 표시될 수 있습니다. 공개 콘텐츠에 본인이나 다른 사람의 개인정보를 올리지 않도록 주의해 주세요.",
      "성장일기와 관련 사진은 회원별 접근 권한으로 보호합니다. 사진은 권한이 있는 이용자에게 제한된 시간 동안 제공될 수 있습니다.",
    ],
  },
  {
    title: "5. 개인정보의 제3자 제공",
    paragraphs: ["운영자는 개인정보를 판매하지 않습니다. 현재 별도로 개인정보를 제3자에게 제공하는 기능은 확인되지 않았습니다. 법률에 근거가 있거나 필요한 동의를 받은 경우 등 관계 법령이 허용하는 경우에만 제3자에게 제공할 수 있습니다."],
  },
  {
    title: "6. 개인정보 처리 업무와 국외 처리",
    bullets: [
      ["Supabase", "회원 인증, 데이터베이스, 회원 콘텐츠와 사진 저장을 위해 사용합니다. 핵심 데이터베이스 리전은 서울입니다. 서비스 이용 과정에서 이메일 주소, 계정 식별정보, 콘텐츠, 사진 및 인증·운영 정보가 처리됩니다."],
      ["Vercel", "웹사이트 호스팅, 요청 전달과 서비스 운영에 사용합니다. 현재 운영 서버 함수 리전은 미국( iad1 )입니다. 접속·요청 정보와 오류·운영 기록이 처리될 수 있습니다."],
      ["Google Gmail", "회원가입 확인과 비밀번호 재설정 이메일을 보내는 데 사용합니다. 수신 이메일 주소와 인증 코드가 메일에 포함됩니다. Gmail의 실제 처리 국가와 보유기간은 현재 확인되지 않았습니다."],
    ],
  },
  {
    title: "7. 자동 수집과 브라우저 저장",
    paragraphs: [
      "서비스 운영 및 방문 통계를 위해 페이지 경로, 방문 시각, 유입 경로, 대략적인 위치, 브라우저·기기 범주와 방문자 구분을 위한 정보가 처리될 수 있습니다. Vercel Web Analytics를 사용합니다.",
      "로그인 상태를 유지하기 위해 브라우저에 인증 정보가 저장될 수 있으며, 서비스 기능 제공을 위해 브라우저의 로컬 저장소가 사용될 수 있습니다. 브라우저 설정에서 저장을 제한하면 로그인이나 일부 기능이 정상 작동하지 않을 수 있습니다.",
    ],
  },
  {
    title: "8. 정보주체의 권리와 행사 방법",
    paragraphs: [
      "회원과 정보주체는 개인정보 열람, 정정, 삭제, 처리정지 및 동의 철회 등 관계 법령에 따른 권리를 행사할 수 있습니다. 법정대리인은 법령이 허용하는 범위에서 아동을 대신해 권리를 행사할 수 있습니다.",
      "권리 행사는 3254lee@naver.com으로 요청해 주세요. 본인 또는 대리인 여부를 확인하는 데 필요한 최소한의 정보를 요청할 수 있습니다. 이메일에 비밀번호나 인증 코드를 보내지 마십시오.",
    ],
  },
  {
    title: "9. 개인정보의 안전한 관리",
    paragraphs: ["운영자는 계정 인증, 접근 권한 관리, 데이터베이스 접근 통제와 비공개 사진 접근 제한 등 개인정보를 안전하게 관리하기 위한 조치를 적용합니다."],
  },
  {
    title: "10. 개인정보 보호 및 침해 상담",
    paragraphs: [
      "개인정보 보호 및 관련 문의 담당자: 이왕섭",
      "문의 이메일: 3254lee@naver.com",
      "개인정보 침해에 관한 상담이나 신고는 개인정보침해 신고센터(국번 없이 118) 등 관계 기관에 문의할 수 있습니다.",
    ],
  },
  {
    title: "11. 방침의 변경",
    paragraphs: ["이 개인정보처리방침이 변경되면 변경 내용과 시행일을 서비스에서 확인할 수 있도록 공개합니다."],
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
          <h1 className="text-2xl font-bold sm:text-3xl">거북이처럼 개인정보처리방침</h1>
          <p className="mt-3 text-sm text-[#718573]">거북이처럼은 서비스 제공에 필요한 개인정보를 안전하게 처리합니다.</p>
        </header>
        <article className="mt-6 space-y-8 rounded-[24px] border border-[#e3e9df] bg-white p-5 shadow-sm sm:p-9">
          {sections.map((section) => (
            <section key={section.title}>
              <h2 className="text-lg font-bold text-[#405a46]">{section.title}</h2>
              {section.paragraphs && (
                <div className="mt-3 space-y-3 text-sm leading-7 text-[#526b58] sm:text-base">
                  {section.paragraphs.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
                </div>
              )}
              {section.bullets && (
                <ul className="mt-3 space-y-3 text-sm leading-7 text-[#526b58] sm:text-base">
                  {section.bullets.map(([label, text]) => (
                    <li key={label}><strong className="font-semibold text-[#405a46]">{label}:</strong> {text}</li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </article>
        <nav aria-label="정책 문서" className="mt-6 flex flex-wrap gap-5 text-sm font-semibold text-[#668b6c]">
          <Link href="/privacy" className="inline-flex min-h-11 items-center hover:underline">개인정보처리방침</Link>
          <Link href="/terms" className="inline-flex min-h-11 items-center hover:underline">이용약관</Link>
        </nav>
      </div>
    </main>
  );
}
