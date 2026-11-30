# 회원 탈퇴·장애 대응

## 처리 원칙

회원은 마이페이지에서 비밀번호를 재인증하고 탈퇴 요청을 저장한다. 저장되는 즉시 요청은 취소할 수 없는 작업 잠금으로 간주한다. 대기 중에도 게시글·댓글·좋아요·성장 기록·거북이·신고·차단, 사진 및 Auth 프로필을 바꿀 수 없으며 현재 브라우저는 로그아웃한다. 다른 기기에 이미 발급된 JWT는 만료 전까지 읽기 요청을 할 수 있지만 DB 변경은 요청 잠금에서 거부해야 한다.

순서는 ① 사전 익명화와 개인 성장·개체·좋아요 정리 ② Storage API로 본인 사진 삭제 ③ Auth 사용자 삭제다. 사진 삭제 또는 Auth 삭제에 실패하면 요청 행과 익명화 상태를 유지한다. 재시도는 멱등이어야 한다. 사진이 이미 지워지면 원본은 백업이 없는 한 복원할 수 없다. Auth 삭제 시 reviews.user_id ON DELETE CASCADE에 따라 기존 GAMELOG 리뷰도 삭제된다.

탈퇴 회원의 게시글·댓글 원문, 작성자 연결과 사진을 제거한다. 다른 회원 댓글·답글 관계 보존에 필요한 부모 게시글·댓글만 익명 placeholder로 남긴다. 다른 회원이 작성한 댓글·답글·사진은 보존한다. 차단은 차단한 로그인 회원에게 적용하고, 비회원 공개 열람은 유지한다.

## 운영자 재시도

1. 사용자 본인과 탈퇴 요청 행을 확인한다. 서비스 키는 브라우저/로그에 넣지 않는다.
2. 요청 상태와 오류 범주를 확인한다. 준비 단계가 끝났어도 pending 잠금과 로그아웃은 유지한다.
3. storage.objects에 SQL DELETE하지 않는다. 제공된 운영 protect_delete 함수는 storage.allow_delete_query가 true가 아닐 때 SQLSTATE 42501로 차단한다. GUC를 설정하는 RPC/SQL 경로는 금지하고 파일은 Storage API로 지운다.
4. 사용자 UUID, 버킷, 경로 소유권이 다르면 중지하고 수동 확인한다.
5. 검증된 요청은 별도 승인 후 제한된 서버에서만 처리한다. 서버에 SUPABASE_URL과 SUPABASE_SERVICE_ROLE_KEY가 필요하며, 키는 서버 환경변수로만 둔다.
   node scripts/process-withdrawal.mjs <신청자-UUID> <프로젝트-ref> --process-verified-request
6. 계정 삭제 상태, Storage API 결과, 남은 요청 여부만 기록하고 토큰·비밀키·개인 데이터는 로그에서 제외한다.

## 실패/장애 대응

- 반복 실패나 결과 불확실 시 WITHDRAWAL_PROCESSING_ENABLED=false로 자동 시도를 멈추고 운영자 재시도도 보류한다.
- 요청행을 지우거나 잠금을 해제하지 않는다. 회원은 직접 취소할 수 없다. 철회 예외가 필요하면 별도 승인된 개인정보/복구 절차를 먼저 만든다.
- 익명화 이후 오류에서 게시글·댓글 원문을 복원하지 않는다. 사용자에게 원문 제거와 사진 일부 삭제 가능성을 알리고, 계정은 삭제 완료까지 잠긴다.
- Storage API 삭제 성공 뒤 Auth 삭제 실패: 요청과 계정은 남지만 사진은 일부 또는 모두 지워졌을 수 있다. Storage API로 남은 파일을 확인한 뒤 동일 요청을 재시도한다.
- Auth 삭제 성공 후 데이터베이스 cascade로 GAMELOG 리뷰와 연결 데이터도 삭제된다. 사이트 코드 롤백은 복구하지 못한다. 데이터 복원은 승인된 백업 시점의 DB/Auth/Storage를 격리 환경에서 검증한 뒤 별도 승인받는다.
- 완료 전에는 로그아웃 및 데이터 변경 불가 상태를 안내하고, 완료 후에는 탈퇴 완료를 안내한다.

## 무료 백업·복구 절차 (승인 후)

Supabase Free는 자동 일일 백업을 제공하지 않는다. 아래는 현재 활성화된 운영 작업이 아니라 승인 후 실행용 준비 절차다.

1. Windows Credential Manager 등으로 접속 문자열을 제공하고 PowerShell 프로세스 환경변수에만 둔다. 값·service role key·Auth/Storage 토큰을 스크립트 인수, CI artifact, 로그, Git에 넣지 않는다.
2. Supabase CLI로 public 구조와 데이터를 덤프한다. Auth/Storage 관리 스키마는 빠지므로 Auth 계정의 재생성 가능한 최소 속성을 별도 암호화한다. 합성 CI에서 Admin API createUser의 id 지정으로 원래 UUID를 재생성하는 경로를 검증한다. password hash/세션은 이번 테스트에 포함하지 않았다. UUID 지정이 거절되는 다른 환경에서는 FK와 사진 경로용 crosswalk가 필요하다.
3. 두 Storage bucket의 객체를 Storage API/S3 호환 도구로 받는다. bucket/path/size/SHA-256, 공개 설정과 MIME/크기 제한을 함께 보관한다.
4. DB dump, Auth manifest, Storage manifest와 파일을 같은 날짜·시각으로 묶어 BitLocker 암호화 볼륨에 저장한다. 하루 실행과 30일 이후 파기를 목표로 하며 실행자, 결과, 파일 해시, 삭제 기록을 남긴다.
5. Task Scheduler는 로컬 예약을 무료로 할 수 있다. 다만 기기 손실 대비 무료 오프사이트 저장공간의 개인정보·용량·보안 적합성은 확인되지 않아, 승인 전 외부 클라우드로 회원 자료를 보내지 않는다.
6. 복구는 운영 프로젝트가 아닌 격리 프로젝트에서 한다. 지원 Auth Admin API가 원래 UUID를 수락하는지 격리 환경에서 확인한다. 수락되면 FK와 Storage 경로는 원본 UUID로 유지하고, 거절되면 승인된 crosswalk로 재매핑한다. post/comment/parent, turtle/growth, reviews, 사진 바이트, 공개/비공개 접근과 비밀번호 재설정을 확인한다.

개발 CI는 합성 A/B Auth ID, posts, parent/reply comments, turtle/growth, GAMELOG review와 Storage bytes를 격리 Supabase 두 개 사이에서 복원하고 요청한 원래 Auth UUID가 재생성되는지와 FK·경로를 확인한다. 이는 운영 백업이나 실데이터 복원 성공이 아니다. password hash와 기존 세션은 이번 테스트 범위가 아니며 복구 후 비밀번호 재설정이 필요하다.
