export const PUBLIC_CONTACT_EMAIL = "3254lee@naver.com";
export const SIGNUP_POLICY_VERSION = "2026-12-14";
export const SIGNUP_CODE_PATTERN = "[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}";

export function guardianInquiry(ageBand: "under14" | "14to18") {
  const subject = "LIKE TURTLE 미성년자 가입 문의";
  const age = ageBand === "under14" ? "만 14세 미만" : "만 14~18세";
  const body = `가입 희망 연령대: ${age}\n법정대리인께 가입 안내를 요청합니다.\n비밀번호, 인증번호, 신분증 사본은 보내지 마세요.`;
  return `mailto:${PUBLIC_CONTACT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

