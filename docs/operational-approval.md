# LIKE TURTLE 운영 반영 승인 요청서

작성일: 2026-11-30
검토 대상: 3254lee-coder/gamelog / dev/web-readiness
요청 상태: 문서 검토용. 개발 브랜치 코드 4aebda25a78735aad329606662eef4b7ff4fa95c, 통합 CI #88 성공. 아래 승인 전 운영 작업 없음.
CI 결과: https://github.com/3254lee-coder/gamelog/actions/runs/46336435882

## 적용 후보

- DB migration 001~009. 009은 탈퇴 요청 대기 단계부터 앱 데이터/Auth 프로필/Storage 사진 쓰기를 잠그고 회원의 취소 권한을 제거한다. 운영 Auth UPDATE trigger 호환성 확인이 중요하다.
- 탈퇴 요청 후 로컬 로그아웃/대기 안내, 약관·개인정보 문구 정합성.
- GAMELOG reviews.user_id ON DELETE CASCADE에 따라 탈퇴 때 해당 사용자의 게임 리뷰 삭제.
- 차단한 로그인 회원의 직접 API/화면/연결 알림에서만 차단 상대 콘텐츠 숨김. 비회원 공개 열람 유지.

## 먼저 결정할 운영정책

1. 다른 회원의 댓글·답글을 보존하기 위해 필요한 익명 게시글/댓글 자리표시자 유지: 수락 여부 ______
2. 하루 1회/최대 30일 backup 목표: 탈퇴 개인정보가 만료 전 백업에 포함될 수 있음. 보유 근거, 접근자, 복구 후 탈퇴 재적용, 파기 담당과 기록 확정 ______
3. 무료 저장소: 로컬 암호화·Task Scheduler는 준비 가능하지만 기기 분실 대비 offsite 백업은 아직 없다. 안전한 무료 저장소의 개인정보/용량 적합성 확인 전 회원자료를 외부에 올리지 않음. 수락 여부 ______
4. Auth 복구: 합성 CI에서는 Admin API createUser의 id 지정으로 원래 UUID 보존을 확인했다. 운영 프로젝트의 허용성, password hash/session 재현은 미확인이다. 복구 시 재설정 비밀번호/Password Hash 복원 절차 ______
5. 요청 이후 사용자 취소: 후보 설계에서는 직접 취소를 막고 운영자/서비스 role 경로로만 처리한다. 철회 예외 절차 ______
6. 탈퇴 장애 담당자/응답시간 ______

## 배포 전 필수 checklist

- [ ] dev 브랜치 코드 review 및 최신 통합 CI 성공
- [ ] 001~009 파일과 순서, 운영 RLS/FK/RPC/trigger/Storage 정책 재대조
- [ ] 관리자 UID 일치 확인. 비밀키/회원 행/실제 사진을 로그에 출력하지 않음
- [ ] 운영과 분리된 동등 Supabase에 migration 적용. 009 Auth update/login/refresh, pending write lock, Storage API delete 및 withdrawal retry 검증
- [ ] 승인된 DB/Auth/Storage backup 생성. 파일 SHA-256 확인. 별도 테스트 환경 restore에서 참조와 로그인 재설정 확인
- [ ] 일일/30일 보존 목적·접근통제·복구 후 탈퇴 재적용·파기 책임과 법률/개인정보 검토 확정
- [ ] 개인정보처리방침·약관 2026-11-30과 신규 동의 필요 여부 검토
- [ ] Vercel preview smoke test, Auth redirect, anon key. service role key는 server-only
- [ ] 운영 장애 및 탈퇴 재시도 담당자 지정
- [ ] DB migration, main merge, Vercel deploy 각각 별도 명시 승인
- [ ] WITHDRAWAL_PROCESSING_ENABLED는 false 유지. 운영 관측/수동 처리 준비 후 자동 탈퇴 활성화를 별도 승인

## 독립 승인

- 운영 DB 변경 승인자/일시 ____________________
- main 병합 승인자/일시 ____________________
- Vercel 운영 배포 승인자/일시 ____________________
- 자동 탈퇴 활성화 승인자/일시 ____________________
- backup·복구 및 개인정보 보유정책 승인자/일시 ____________________

이 문서 작성과 개발 브랜치 테스트는 운영 작업 승인을 의미하지 않는다. 승인 완료 전에는 운영 DB 변경, 실회원 삭제, main 병합, 운영 배포, 자동 탈퇴 활성화를 진행하지 않는다.
