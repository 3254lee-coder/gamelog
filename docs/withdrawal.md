# 회원 탈퇴·장애 대응

## 처리 원칙

회원은 마이페이지에서 비밀번호를 재인증하고 탈퇴 요청을 저장한다. 저장되는 즉시 요청은 취소할 수 없는 작업 잠금으로 간주한다. 대기 중에도 게시글·댓글·좋아요·성장 기록·거북이·신고·차단, 사진 및 Auth 프로필을 바꿀 수 없으며 현재 브라우저는 로그아웃한다. 다른 기기에 이미 발급된 JWT는 만료 전까지 읽기 요청을 할 수 있지만 DB 변경은 요청 잠금에서 거부해야 한다.

순서는 ① 게시글 및 종속 댓글 삭제와 개인 성장·개체·좋아요 정리 ② Storage API로 본인 사진 삭제 ③ Auth 사용자 삭제다. 사진 삭제 또는 Auth 삭제에 실패하면 요청 행과 DB 처리 상태를 유지한다. 재시도는 멱등이어야 한다. 사진이 이미 지워지면 원본은 백업이 없는 한 복원할 수 없다. Auth 삭제 시 reviews.user_id ON DELETE CASCADE에 따라 기존 GAMELOG 리뷰도 삭제된다.

탈퇴 회원이 작성한 게시글과 댓글을 삭제합니다. 해당 게시글에 달린 다른 회원의 댓글과 답글, 삭제 대상 댓글 아래의 답글도 함께 삭제합니다. 무관한 다른 회원의 게시글·댓글·성장일기·사진과 미연결 사진은 보존합니다. 미연결 본인 사진이 확인되면 요청을 대기 상태로 유지하고 운영자가 확인한다.

## 운영자 재시도

1. 사용자 본인과 탈퇴 요청 행을 확인한다. 서비스 키는 브라우저/로그에 넣지 않는다.
2. 요청 상태와 오류 범주를 확인한다. 준비 단계가 끝났어도 pending 잠금과 로그아웃은 유지한다.
3. storage.objects에 SQL DELETE하지 않는다. 제공된 운영 protect_delete 함수는 storage.allow_delete_query가 true가 아닐 때 SQLSTATE 42501로 차단한다. GUC를 설정하는 RPC/SQL 경로는 금지하고 파일은 Storage API로 지운다.
4. 사용자 UUID, 버킷, 경로 소유권이 다르면 중지하고 수동 확인한다.
5. 검증된 요청은 별도 승인 후 제한된 서버에서만 처리한다. 처리에는 SUPABASE_URL과 SUPABASE_SERVICE_ROLE_KEY가 필요하며, 키는 서버 환경변수로만 둔다.
   `BACKUP_ROOT`, `WITHDRAWAL_TOMBSTONE_PATH`, `WITHDRAWAL_TOMBSTONE_HEAD_PATH`, `WITHDRAWAL_TOMBSTONE_WITNESS_PATH`, `WITHDRAWAL_TOMBSTONE_KEY`를 지정한다. witness는 원장·checkpoint와 다른 실제 저장장치에 두며 같은 PC의 다른 폴더는 독립 witness가 아니다. 새 설치는 먼저 `node scripts/initialize-withdrawal-ledger.mjs`로 genesis 원장과 checkpoint를 만들고, 원장이 genesis만 가진 상태에서 `node scripts/process-withdrawal.mjs --initialize-witness <프로젝트-ref>`로 독립 witness를 초기화한다. 회원 처리는 `node scripts/process-withdrawal.mjs <신청자-UUID> <프로젝트-ref> --process-verified-request`를 사용한다.
6. 계정 삭제 상태, Storage API 결과, 남은 요청 여부만 기록하고 토큰·비밀키·개인 데이터는 로그에서 제외한다.

## 비공개 Storage 복구 기록을 사용하는 예약 처리

`storage-journal` 모드는 기존 탈퇴 요청, 사진 소유권 검사, Storage API 삭제, Auth 삭제를 재사용한다. 이전 파일 원장·Witness 모드는 해당 방식을 사용한 복구점의 검증을 위해 유지한다. 두 처리기를 같은 프로젝트에서 함께 사용하면 각각의 복구 기록이 누락될 수 있다. 신규 전환 전에 기존 운영 삭제 이력 및 사용 가능한 백업을 대조한다. 과거 삭제 기록을 새 원장에 반영할 수 없는 경우 해당 복구점의 공개 복구를 보류한다.

- 승인된 대상의 Supabase Storage API로 `lt-withdrawal-recovery` 비공개 버킷을 만든다. 허용 형식은 `application/json`, 객체 크기 상한은 1 MiB다. 비회원·일반 회원으로 읽기·등록·수정·삭제가 거부되는지 확인한다. 실제 운영 정책에 적용된 Storage 정책 전부를 대조한 뒤 진행한다.
- `016`은 서명이 아직 유효해도 삭제되거나 로그아웃된 세션으로 회원 데이터·사진과 관리자 대시보드에 접근하는 것을 차단한다. 예약 처리기는 이 세션 확인 함수가 적용된 뒤에만 삭제를 시도한다. 이미 발급된 사진 서명 URL은 만료나 파일 삭제까지 공급자 설정에 따른 접근이 가능할 수 있다.
- 해당 프로젝트에서 새로운 UUID 세대값을 정하고 서버 전용 환경에 `WITHDRAWAL_JOURNAL_GENERATION`, `WITHDRAWAL_TOMBSTONE_SCOPE`, `WITHDRAWAL_TOMBSTONE_KEY`를 설정한다. 초기화는 `node scripts/withdrawal-recovery-journal.mjs initialize <project-ref>`로 명시적으로 한 번 수행한다. 기존 객체를 덮어쓰거나 누락된 기록을 자동 재생성하지 않는다.
- Vercel은 매일 03:00 KST가 속한 시간대에 예약 처리기를 호출하도록 구성한다. 호출 시각은 Hobby 스케줄의 실행 편차가 적용된다. HTTPS 요청의 `CRON_SECRET`과 프로젝트 ref를 검증한다. 처리기는 `WITHDRAWAL_PROCESSING_ENABLED=true` 및 `WITHDRAWAL_PROCESSING_MODE=storage-journal`가 함께 설정되어야 실행된다. 서버 역할 키나 무기한 전달 토큰을 DB HTTP 큐에 저장하지 않는다.
- 작업 한 번에 최대 3개 요청을 검사한다. 순서는 암호화된 커서로 이어받는다. 삭제 전 회원 UUID의 HMAC 표식을 기록하고 다시 읽어 검증한다. 처리 실패는 요청과 잠금을 보존해 다음 주기에 이어간다. Auth에서 계정 부재를 확인한 경우에만 완료로 집계한다. 비정상 종료 후 `worker.lock`이 남으면 이전 호출과 원격 쓰기가 종료됐음을 확인하고 기록을 점검한 뒤에만 잠금을 해제한다. 단순 시간 만료로 승계하지 않는다.
- 복구점에는 이 버킷이 포함되지 않는다. 원본의 신청 및 처리에 대한 쓰기를 승인된 변경 창에서 멈추고, 대기열과 새 접수분을 확인한 뒤 `node scripts/withdrawal-recovery-journal.mjs export <project-ref> <protected-file>`로 서명된 기록을 확보한다. 보호된 내보내기 파일 및 키는 복구점과 분리한다. 현재 기준 리비전은 원본 상태를 확인한 책임자가 별도의 승인 기록에 남긴다. 백업 또는 복구 후보에서 스스로 계산한 리비전을 기준으로 승인하지 않는다.
- 로컬 복구는 `--withdrawal-recovery-export`와 보호된 기준값 `WITHDRAWAL_EXPECTED_REVISION`을 받아 검증한다. 오래된 복구점에서도 현재 프로젝트가 이 모드를 사용하면 `WITHDRAWAL_PROCESSING_MODE=storage-journal`를 설정한다. 복구 대상에서는 재삭제, 종속 답글 삭제 및 독립 콘텐츠·사진 보존, Auth·Storage·DB 접근을 검증한 뒤 공개 여부를 별도로 판단한다.
- 같은 공급자 안의 원본과 복구 기록을 모두 잃거나, 원본과 기준 리비전이 함께 과거로 돌아갔다는 의심이 있으면 서명만으로 최신성을 증명할 수 없다. 승인 기록과 비교할 수 없는 복구는 격리 상태로 둔다. 기록 키·보유 기간, 용량 상한 대응과 이전 세대 정리 방법은 운영 승인 전에 정한다.

### 독립 탈퇴 기록

개발 브랜치의 운영자 처리기는 개인정보 원문 대신 회원 UUID의 HMAC 지문, Supabase 프로젝트 범위, 순번, 시각 및 앞 레코드 서명을 JSONL 원장에 기록한다. 별도 `WITHDRAWAL_TOMBSTONE_HEAD_PATH`에는 마지막 순번과 서명을 가진 MAC 서명 checkpoint를 원자 교체와 fsync로 저장한다. 추가 `WITHDRAWAL_TOMBSTONE_WITNESS_PATH`에는 각 원장 서명과 단조 증가 순번을 별도 MAC chain으로 기록한다. 프로세스는 witness가 원장 및 checkpoint와 다른 장치에 있고 backup root 밖에 있는지 검사하며, 함께 과거로 복원된 원장·checkpoint를 witness가 앞서 있으면 fail-closed한다. 원장 기록 후 witness 쓰기 전에 중단된 경우 다음 재시도에서 원장을 대조해 witness를 따라잡고 중복 삭제 표식은 추가하지 않는다. HMAC 키는 별도 비밀 저장소에서 프로세스 환경변수 `WITHDRAWAL_TOMBSTONE_KEY`로만 제공하고, `WITHDRAWAL_TOMBSTONE_SCOPE`에는 해당 프로젝트 ref를 둔다. 초기화 전 기존 탈퇴 표식이 있는 원장에 새 witness를 연결하는 것은 허용되지 않는다. 원장·checkpoint는 backup snapshot 및 30일 파기 대상 밖의 접근 제한된 암호화 저장소에 둔다. 원장과 witness의 동기화가 끝나지 않으면 Storage/Auth 정리를 진행하지 않는다.

최초 증분 시험은 임시 파일로 원장과 local checkpoint를 함께 과거로 복원하고, 외부 witness의 더 높은 순번이 이를 거부하는지 확인한다. 임시 파일 시험은 처리 로직만 증명한다. 별도 물리 장치/관리자가 실제로 분리되어 있는지는 운영자가 장치·ACL·암호화를 지정한 후 확인해야 한다. witness가 없거나 손상되거나 현재 ledger보다 앞서 있으면 자동 재초기화하지 말고 운영자 복구 승인 전까지 중단한다.

### 기존 사진 소유권 전환

011–012 정책은 Storage `owner_id`가 게시글 작성자와 일치하는 사진만 공개 게시글에 연결한다. 기존 객체의 `owner_id`가 비어 있거나 경로 prefix·게시글 작성자와 불일치하면 새 접근은 차단되고 탈퇴 사진 목록도 `photo ownership needs review`로 fail-closed한다. 이를 우회해 버킷을 공개하거나 Storage SQL 직접 삭제를 하지 않는다.

운영 전에는 경로를 출력하지 않는 집계 preflight로 버킷별 누락·불일치·미연결 건수를 먼저 확인한다. 누락 객체는 prefix UUID, `image_paths`, 단일 게시글 작성자 관계가 모두 일치하는 경우만 후보로 분류한다. 불일치·중복·게시글 없는 객체는 수동 검토 대상으로 남긴다. 후보 매핑은 격리 환경의 합성 파일로 접근·탈퇴·복구를 시험한 뒤, 공식 지원되는 Storage API/마이그레이션 방식과 승인된 백업이 마련된 경우에만 별도 승인을 받아 적용한다. 지원되는 안전한 소유권 갱신 수단이 확인되지 않으면 기존 파일을 비공개 상태로 유지하고 소유자 재업로드 또는 운영자 확인 절차를 택한다. 데이터가 모호한 상태에서 `owner_id`를 추정해 일괄 갱신하지 않는다.

복구 실행기는 독립 원장과 키를 검증하지 못하면 중단한다. snapshot보다 나중에 탈퇴한 사용자가 snapshot Auth manifest에 있으면, 복원된 로컬 격리 프로젝트에서 탈퇴 요청을 다시 만들고 기존 `lt_prepare_withdrawal` → Storage API 제거 → Auth Admin 삭제 흐름으로 재처리한다. 다른 회원 답글·사진과 placeholder 연결을 검증하기 전에는 복원 환경을 공개하지 않는다. 원장은 snapshot/retention root 밖에 있어야 한다.

이 파일은 아직 실제 운영 원장으로 승인되거나 등록되지 않았다. HMAC은 수정 및 키 없는 위조를 탐지하지만, 유효한 과거 원장 전체로 되돌리는 공격까지 단독으로 감지하지는 못한다. 기대 head를 별도 보안 경계에 고정하고 오프사이트 복제·ACL·BitLocker를 검증하기 전에는 운영 활성화 금지다. Vercel 서버리스 파일시스템은 영속 원장으로 사용할 수 없으므로 API route의 실제 처리기는 Vercel 환경에서 fail-closed(503)한다. 별도 승인과 영속 저장 설계가 완료되기 전까지 `WITHDRAWAL_PROCESSING_ENABLED=false`를 유지한다.

## 실패/장애 대응

- 반복 실패나 결과 불확실 시 WITHDRAWAL_PROCESSING_ENABLED=false로 자동 시도를 멈추고 운영자 재시도도 보류한다.
- 요청행을 지우거나 잠금을 해제하지 않는다. 회원은 직접 취소할 수 없다. 철회 예외가 필요하면 별도 승인된 개인정보/복구 절차를 먼저 만든다.
- 익명화 이후 오류에서 게시글·댓글 원문을 복원하지 않는다. 사용자에게 원문 제거와 사진 일부 삭제 가능성을 알리고, 계정은 삭제 완료까지 잠긴다.
- Storage API 삭제 성공 뒤 Auth 삭제 실패: 요청과 계정은 남지만 사진은 일부 또는 모두 지워졌을 수 있다. Storage API로 남은 파일을 확인한 뒤 동일 요청을 재시도한다.
- Auth 삭제 성공 후 데이터베이스 cascade로 GAMELOG 리뷰와 연결 데이터도 삭제된다. 사이트 코드 롤백은 복구하지 못한다. 데이터 복원은 승인된 백업 시점의 DB/Auth/Storage를 격리 환경에서 검증한 뒤 별도 승인받는다.
- 완료 전에는 로그아웃 및 데이터 변경 불가 상태를 안내하고, 완료 후에는 탈퇴 완료를 안내한다.

## 무료 백업·복구 절차 (승인 후)

Supabase Free는 자동 일일 백업을 제공하지 않는다. 아래는 현재 활성화된 운영 작업이 아니라 승인 후 실행용 준비 절차다.

### Windows 예약과 보관기간

- 일요일 05:00 KST 백업과 매일 05:30 KST 보관 점검을 별도 작업으로 등록한다. 보관 작업은 등록 명령의 `-RetentionOnly`를 사용한다. 등록과 활성화 전용 옵션을 제외한 실행은 계획만 표시한다.
- 로그아웃 중 실행은 제한된 실행 권한과 암호 로그온을 사용한다. `-RunAsCredential`의 Windows 자격은 작업 스케줄러에만 저장한다. 같은 계정으로 EFS 키와 DPAPI로 암호화한 장기 백업 자격을 준비하고, 로그아웃을 포함한 시험에서 파일 읽기와 복호화를 확인한 후 활성화한다. DPAPI 파일 경로는 해당 계정의 `LOCALAPPDATA\LikeTurtle\backup-credentials.xml`이다. 작업 계정에서 Node와 PostgreSQL 클라이언트를 실행할 수 있어야 한다.
- 절전 복귀는 Windows 타이머와 전원 설정이 허용할 때 동작한다. 완전 종료 중에는 실행할 수 없으며, 다음 부팅 이후 `StartWhenAvailable`로 놓친 실행을 따라잡는다. 실행 성공 표시와 다음 실행 시각을 확인한다. 실패하거나 성공 표시가 오래됐으면 보호된 로그를 확인하고 같은 실행 계정으로 재실행한다.
- 보관 작업은 전용 폴더와 운영 프로젝트 식별자를 확인한 뒤 경과한 백업의 목록, 경로, 해시, Storage 목록을 검증한다. 실제 목록에 없는 파일, 다른 프로젝트, 링크, 손상·불완전본은 자동 삭제하지 않는다. 최신 유효 복구점이 30일에 도달하면 실패를 기록한다. 이를 보관기간 연장으로 처리하지 말고 즉시 유효한 대체 복구점을 만든 후 만료본을 파기한다. 오래된 불완전본은 해당 파일의 생성 경위와 전용 경로를 확인한 뒤 운영자가 파기한다.

### GAMELOG 정리 전후 복구

- 제거 전 복구본에는 `reviews`가 포함된다. 기존 매니페스트와 덤프의 테이블 목록을 유지하고, 해당 복구본에 맞는 복구 경로를 계속 지원한다.
- 운영에서 제거하기 전에 별도 마이그레이션과 격리 검증을 준비한다. 새 백업은 DB 카탈로그에서 테이블 존재 여부를 확인해 동일 스냅샷의 매니페스트에 남기고, 제거된 상태에서만 리뷰 조회를 건너뛰어야 한다. API 실패나 스키마 캐시 불일치를 테이블 제거로 해석하지 않는다.
- 새 복구본은 매니페스트와 덤프의 테이블 목록을 대조하고 리뷰가 없는 경우에만 리뷰 복원·탈퇴 재적용 검사를 생략한다. 기존 복구본에는 기존 리뷰 검사를 수행하고 나중에 정리 마이그레이션을 적용한다. 양쪽 복구본을 합성 데이터로 확인한 뒤 운영 제거를 진행한다.

1. Windows Credential Manager 등으로 접속 문자열을 제공하고 PowerShell 프로세스 환경변수에만 둔다. 값·service role key·Auth/Storage 토큰을 스크립트 인수, CI artifact, 로그, Git에 넣지 않는다.
2. Supabase CLI로 public 구조와 데이터를 덤프한다. Auth/Storage 관리 스키마는 빠지므로 Auth 계정의 재생성 가능한 최소 속성을 별도 암호화한다. 합성 CI에서 Admin API createUser의 id 지정으로 원래 UUID를 재생성하는 경로를 검증한다. password hash/세션은 이번 테스트에 포함하지 않았다. UUID 지정이 거절되는 다른 환경에서는 FK와 사진 경로용 crosswalk가 필요하다.
3. 두 Storage bucket의 객체를 Storage API/S3 호환 도구로 받는다. bucket/path/size/SHA-256, 공개 설정과 MIME/크기 제한을 함께 보관한다.
4. DB dump, Auth manifest, Storage manifest와 파일을 같은 날짜·시각으로 묶어 기존 보호된 BitLocker 볼륨 또는 EFS 암호화 디렉터리에 저장한다. EFS는 하위 파일의 암호화 속성도 확인하며 기기 밖의 보관본을 다른 승인 기기에서 열 수 있도록 인증서와 복구 키의 독립 복구를 먼저 실증한다. 주 1회와 최대 30일은 검토 기준이다. 실행자, 결과, 파일 해시, 파기 기록을 남긴다.
5. Task Scheduler는 로컬 예약을 무료로 할 수 있다. 다만 기기 손실 대비 무료 오프사이트 저장공간의 개인정보·용량·보안 적합성은 확인되지 않아, 승인 전 외부 클라우드로 회원 자료를 보내지 않는다.
6. 복구는 운영 프로젝트가 아닌 격리 프로젝트에서 한다. 지원 Auth Admin API가 원래 UUID를 수락하는지 격리 환경에서 확인한다. 수락되면 FK와 Storage 경로는 원본 UUID로 유지하고, 거절되면 승인된 crosswalk로 재매핑한다. post/comment/parent, turtle/growth, reviews, 사진 바이트, 공개/비공개 접근과 비밀번호 재설정을 확인한다.

7. 탈퇴 원장과 별도 head checkpoint를 백업 폴더 밖에 보호하고, snapshot 복원 명령에는 `--withdrawal-ledger`, `--withdrawal-head`, `--backup-root`를 명시한다. 키 또는 checkpoint가 없거나, 서명·순번·원장 head 검증에 실패하면 restore는 fail-closed한다. 이 방식은 원장 단독 rollback 및 snapshot 복구 시 탈퇴 회원 재생성을 막지만, 원장과 checkpoint가 함께 과거 상태로 복원되거나 같은 장치 전체가 rollback되는 경우는 탐지하지 못한다. 운영에 사용하기 전 checkpoint의 별도 오프사이트/독립 관리 복제와 복구 실증이 필요하다.

개발 CI는 합성 A/B Auth ID, posts, parent/reply comments, turtle/growth, GAMELOG review와 Storage bytes를 격리 Supabase 두 개 사이에서 복원하고 요청한 원래 Auth UUID가 재생성되는지와 FK·경로를 확인한다. 이는 운영 백업이나 실데이터 복원 성공이 아니다. password hash와 기존 세션은 이번 테스트 범위가 아니며 복구 후 비밀번호 재설정이 필요하다.
