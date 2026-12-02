export function authMessage(error: unknown, fallback: string) {
  const code = error && typeof error === "object" && "code" in error ? error.code : "";
  switch (code) {
    case "invalid_credentials": return "이메일 또는 비밀번호를 확인해 주세요.";
    case "email_not_confirmed": return "가입 확인 메일에서 이메일 인증을 완료해 주세요.";
    case "over_email_send_rate_limit":
    case "over_request_rate_limit": return "요청이 많습니다. 잠시 후 다시 시도해 주세요.";
    case "otp_expired":
    case "token_expired":
    case "flow_state_expired":
    case "otp_disabled": return "인증 코드가 만료되었거나 이미 사용되었습니다. 새 코드를 요청해 주세요.";
    case "access_denied":
    case "invalid_flow_state": return "인증을 완료하지 못했습니다. 최신 메일의 코드를 입력하거나 새 코드를 요청해 주세요.";
    case "email_address_not_authorized": return "이메일 발송이 허용되지 않았습니다. 격리 프로젝트의 이메일 설정을 확인해 주세요.";
    case "weak_password": return "더 안전한 비밀번호를 입력해 주세요.";
    case "validation_failed": return "이메일 형식과 입력 내용을 확인해 주세요.";
    default: return fallback;
  }
}
