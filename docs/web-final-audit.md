# LIKE TURTLE 운영 반영 전 최종 검증 기록

- 기준일: 2026-11-30 (Asia/Seoul)
- 저장소: [3254lee-coder/gamelog](https://github.com/3254lee-coder/gamelog)
- 검토 브랜치: `dev/web-readiness`
- 운영 서비스: [like-turtle.vercel.app](https://like-turtle.vercel.app)
- 최종 기능 코드 검증 커밋: `dabd4606d6575e137adfc655e17f23f70f6eee06` (CI #98 성공)
- 최신 감사 정정 CI [#100](https://github.com/3254lee-coder/gamelog/actions/runs/46340028799): 성공. audit, ESLint, 의존성 검사와 격리 Supabase 통합 회귀가 통과했다.
- CI #98/#100은 pending 쓰기 잠금, Storage 보호, 격리 복구 리허설, preflight SQL 및 웹 회귀 검증을 포함한다.
- 운영 `migration_preflight` JSON은 현재 재확보되지 않았다. 아래 읽기 전용 SQL의 운영 실행 결과를 받기 전까지 운영 스키마 호환성 판정은 보류한다.
- 운영 DB, 실제 회원/Auth/Storage 자료, `main`, Vercel 운영 배포는 변경하지 않았다. 자동 탈퇴는 활성화하지 않았다.

## 1. 기존 GAMELOG `reviews` 테이블

기존 감사 기록은 운영 카탈로그 결과를 인용하지만, 사용자가 현재 해당 `migration_preflight` JSON 원본을 찾을 수 없다고 알려왔다. 따라서 이번 최종 판정에서는 `public.reviews`의 운영 존재 여부, RLS 및 Auth FK 동작을 독립 확인된 운영 사실로 표시하지 않는다. 개발 격리 테스트의 합성 fixture에서 리뷰 cascade를 검증했으며, 운영 결과는 아래 SQL 실행 후 대조해야 한다. 실제 행 수·회원 리뷰 데이터는 조회하거나 수정하지 않았다.

개발 브랜치의 앱/컴포넌트/라이브러리/테스트/현재 마이그레이션을 검색한 결과, 운영 LIKE TURTLE 기능에서 `reviews`를 사용하는 호출은 찾지 못했다. `supabase/schema.sql`에는 과거 GAMELOG 스키마 정의가 남아 있다. 즉 “현재 앱의 사용 여부”는 검색상 미사용이지만, 운영 테이블 자체가 비어 있거나 폐기 가능하다는 뜻은 아니다. Auth 삭제의 현재 cascade 대상에 포함되는 데이터로 다뤄야 한다. 일반 탈퇴 이외의 관리자/Auth 삭제 경로도 이 제약의 영향을 받으므로 별도 정책과 복구 책임을 정해야 한다.

## 2. 차단 회원: 직접 API와 상세 페이지

현재 `008_blocked_content_rls.sql`은 인증된 요청에 차단 관계를 적용한다. 차단한 회원의 게시글과 댓글은 PostgREST 직접 SELECT에서 숨기고, 작성자 닉네임을 반환하는 SECURITY DEFINER RPC도 같은 필터를 적용한다. 본인 알림은 연결된 댓글이 보이는 경우에만 조회되도록 제한한다. 상세 페이지는 같은 RLS 대상 게시글 조회를 사용하므로 직접 API와 동일하게 빈 결과가 되고, UI는 존재하지 않거나 삭제된 게시글과 같은 안내를 표시한다.

비회원 정책은 별도 `anon` SELECT 정책으로 `USING (true)`를 유지한다. 차단은 차단한 로그인 회원의 화면/직접 API에만 적용하며, 공개 게시글의 비회원 열람은 보존한다. CI #78에서 직접 PostgREST/RPC 차단과 비회원 게시글·댓글·닉네임 공개 조회가 통과했다. **008은 개발 브랜치의 신규 마이그레이션이며 운영 DB에 적용되지 않았다.** 운영 정책은 게시글/댓글/알림에서 차단 방향을 동일하게 적용할 것을 권고한다.

## 3. 무료 범위 백업·복원 및 리허설

무료 요금제에는 자동 일일 백업이 포함되지 않을 수 있고, 데이터베이스 dump는 Storage 객체의 파일 바이트를 포함하지 않는다. CLI DB dump는 관리형 `auth`와 `storage` 스키마를 제외하므로, 별도 백업과 복구 절차가 필요하다. 자세한 범위는 [Supabase 무료 플랜 백업 FAQ](https://supabase.com/kb/faqs/platform/free-plan-backups), [백업 안내](https://supabase.com/docs/guides/platform/backups), [CLI db dump 참조](https://supabase.com/docs/reference/cli/supabase-config)를 기준으로 확인한다.

개발 브랜치에는 합성 데이터 전용 복구 리허설이 추가됐다. GitHub Actions의 격리 로컬 Supabase 프로젝트에서 사용자 정의 DB 스키마/행을 CLI dump로 내보내고, 별도 새 프로젝트로 복원하며, 합성 Auth 사용자는 Admin API로 새 ID와 테스트 비밀번호를 부여해 재생성하고, Storage API로 합성 파일을 내려받아 비교한 뒤 새 프로젝트에 올려 바이트를 비교한다. 실행기는 loopback URL만 허용한다. 이로써 실제 운영 데이터를 읽거나 내보내지 않는다.

**리허설 결과:** CI #78 성공. 첫 로컬 Supabase 스택에서 `recovery_probe` 합성 스키마/행을 CLI dump로 내보내고 새 두 번째 로컬 스택에 schema/data를 적용했다. Auth Admin API로 합성 계정 메타데이터를 새 ID와 임시 비밀번호로 재생성하고 Storage API 파일 복원/바이트 비교 및 임시 비밀번호 sign-in을 통과했다. 이는 합성 데이터의 격리 복원 증거다. 기존 Auth ID 지정 복원, Auth 비밀번호 해시, 세션/JWT, 실제 앱 FK 연결은 그 당시 CI #78에서 검증되지 않았다. 운영 데이터의 실제 복원이나 RPO/RTO는 검증되지 않았다.

운영 복구 준비 권고:
1. 앱 DB 스키마와 데이터는 정기적으로 CLI dump하여 별도 접근통제·암호화된 보관소에 저장한다. 비밀키와 실데이터를 Git 저장소/CI 로그/일반 workflow artifact에 넣지 않는다.
2. Auth 메타데이터와 Storage 객체/버킷 설정은 DB dump와 분리해 내보내고, Storage는 파일 경로·크기·해시 manifest를 둔다. 이메일/개인정보가 포함된 백업에는 최소 접근권한과 보존기간을 둔다.
3. 같은 프로젝트에 덮어쓰기 전에 새 격리 프로젝트로 복원하고, 스키마/RLS/RPC/제약, 합성 로그인, 파일 해시, 앱 smoke test를 확인한다. Supabase 무료 호스팅에 추가 프로젝트나 보관 공간/트래픽 제한이 있을 수 있으므로 비용 없는 범위 확인이 필요하다.
4. DB/Auth/Storage 복구는 서로 다른 시점 자료를 섞지 않도록 한 복구 시점 manifest로 묶는다. 파일 자체의 복구와 메타데이터 참조 복구를 함께 검증한다.

## 4. 탈퇴·Storage·세션의 잔존 위험

운영자가 2026-11-30 제공한 실제 함수 정의로 확인했다. `storage.protect_delete()`의 소유자는 `supabase_storage_admin`, `SECURITY DEFINER`는 꺼져 있고 함수 설정은 별도 지정이 없다. 함수는 `current_setting('storage.allow_delete_query', true)`가 `true`가 아니면 SQLSTATE `42501`과 Storage API 사용 안내를 내며 삭제를 거부한다. 따라서 이 함수는 해당 GUC를 허용값으로 설정하지 않은 직접 SQL 삭제를 막는다. Storage API의 내부 실행이 그 설정을 적용해 정상 삭제되는 구조로 보이지만, 제공된 함수 정의만으로 운영 API 호출이 실제 성공하는지는 증명되지 않는다. 로컬 Supabase Storage API 삭제는 격리 CI에서 통과했다. 운영 API 삭제는 실행하지 않았다. **DB SQL로 Storage 메타데이터를 직접 DELETE하지 않는다.** 잔존 확인은 비운영 환경에서 운영 Storage 버전/API 동작을 대조하는 것이다.

탈퇴 시작 후 개발 마이그레이션은 앱 데이터 변경을 막지만, 기존 Supabase access JWT는 만료 시각까지 유효할 수 있다. DB 쓰기는 RLS/가드로 거부될 수 있어도 세션 자체를 즉시 무효화하는 것과 같지 않으며, Storage/공개 읽기/RPC 등 모든 요청의 중단을 보장한다고 볼 수 없다. 알림 `read_at` 수정처럼 별도 권한 경로도 운영 반영 전 확인이 필요하다. 재시도는 개인정보 익명화 후 Storage 삭제/Auth 삭제 순서이며, Storage 삭제 성공 뒤 Auth 삭제가 실패하면 사진은 일부 또는 전부 없지만 계정은 남을 수 있다. 파일 백업 없이는 해당 바이트 복구가 불가능하다. 자동 탈퇴를 켜기 전에 재시도 가능한 상태 표시, 관리자 지원 절차, 사진 복구 불가 고지 및 JWT 만료까지의 접근정책을 결정해야 한다.

## 5. 운영 메타데이터 호환성 상태

운영 `migration_preflight` JSON 원본은 현재 확보되지 않았다. 이전 보고서에 기재된 상세 운영 catalog 값은 이번 검토에서 원본 대조를 할 수 없으므로, 운영 호환성 증빙으로 재사용하지 않는다. 사용자는 실제 개인정보·비밀키·Storage 경로를 제외하는 읽기 전용 SQL을 요청했고, [`supabase/migration_preflight.sql`](../supabase/migration_preflight.sql)을 개발 브랜치에 준비했다. 이 SQL은 migration 001~009를 대상으로 카탈로그 메타데이터와 선택된 버킷 설정만 반환하며 행 데이터를 읽지 않고, 제공된 `storage.protect_delete()` 정의를 재조회하지 않는다.

- 사용자가 제공한 `storage.protect_delete()` 정의는 본문/소유자/SECURITY DEFINER 및 기본 GUC 거부 조건을 검토하는 데 재사용했다. 함수 정의만으로 GUC를 설정할 수 있는 전체 주체나 운영 Storage API 동작을 증명할 수 없다.
- `validate_tortoise_reply()` 및 운영 FK/RLS/RPC/trigger/bucket metadata의 원본 JSON 결과는 현재 최종 재검토용으로 제공되지 않았다. 과거 보고서의 요약은 참고 이력일 뿐, 이 시점의 운영 카탈로그 대조 완료로 간주하지 않는다.
- CI는 SQL이 허용된 카탈로그 정보만 출력하고 migration 버전 목록을 검사하는 격리 검증이다. 운영 DB에는 연결하지 않았다. 운영 호환성 판정은 사용자가 Supabase SQL Editor에서 실행한 JSON 결과를 전달한 뒤 완료해야 한다.
- 개발 격리 CI에서 001~009의 migration/app 보안·회귀 경로는 검증했다. 이는 운영에 마이그레이션을 적용한 결과가 아니다.

## 6. 검증·문서화 상태 및 체크리스트

| 항목 | 상태 | 메모 |
|---|---|---|
| GAMELOG reviews 영향 | 분석 완료 | 앱 코드 미사용 검색; Auth 삭제 시 해당 사용자 리뷰 cascade |
| 운영 metadata와 001~009 호환성 | 대기 | `migration_preflight` 원본 JSON 미확보; 읽기 전용 SQL 결과 수신 후 대조 |
| 운영 댓글 validation trigger와 006 익명화 | 대기 | 기존 보고서 요약만 남아 있어 운영 원문 재대조 필요 |
| 차단 회원 직접 API/상세페이지 개선 | 개발 적용 | 마이그레이션 008, 운영 미적용 |
| 공개 비회원 조회 보존 | 격리 CI 통과 | 운영 정책 정의는 JSON 결과 수신 후 재대조 |
| 무료 격리 DB/Auth/Storage 복구 리허설 | 통과 | CI #78에서 합성 custom schema/data dump 및 별도 로컬 프로젝트로 복원, 합성 Auth metadata와 Storage bytes 재생성/검증; 운영 백업 아님 |
| 게시글/댓글/알림·검색/정렬/페이지네이션 | 통과 | CI #78에서 검색·정렬·페이지네이션, 자동 댓글/답글 알림, read_at 권한, 차단 직접 API와 비회원 공개 조회 통과 |
| 관리자/회원 권한 분리 | 통과 | CI #78에서 관리자 신고 검토/해결과 일반 회원 큐 거부, 일반 회원 관리자 RPC/계정 삭제 거부 통과 |
| dependency audit / lint / 빌드 | 통과 | CI #78: `pnpm audit` 취약점 없음, ESLint, Next.js 빌드/타입 검사 성공 |
| 운영 Storage 보호 함수 정의 | 확인 완료 | `supabase_storage_admin` 소유, SECURITY DEFINER 아님; GUC가 true가 아니면 42501로 거부 |
| 운영 Storage API 삭제 경로 | 미검증 | 함수 정의는 제공됐으나 운영 API 호출 및 설정 적용 주체 미검증; 로컬 Storage API는 CI에서 검증 |
| 운영 탈퇴 재시도/사진 복구 | 부분 검증 | 합성 격리 시험; 운영 사진 백업/실제 복구 미검증 |
| 운영 DB/Auth/Storage 백업 복원점 | 미검증 | 실제 백업을 만들지 않음 |
| 모바일 기기별 전체 회귀 | 미검증 | 자동화된 모바일 브라우저 범위 한계 |
| Vercel 운영 배포/롤백 | 수행 안 함 | 별도 승인 필요 |

## 6.1. CI #73~#77 실패와 시정

CI #73~#77은 통합 회귀 테스트에서 실패했다. #78 로그에서 원인을 확인했다. 차단된 회원의 알림은 RLS로 숨겨져야 하는데, 테스트가 차단 설정 뒤 같은 알림의 `read_at` 갱신 결과를 단건 조회하려 해 PostgREST `PGRST116`(0행)으로 실패했다. `read_at` 소유자 권한 검증을 차단 관계 설정 전에 수행하고, 차단 후 직접 알림 조회가 빈 결과인지 확인하도록 테스트 순서를 분리했다. CI #78에서 통과했다.

#78 격리 회귀 결과: 직접 PostgREST/RPC 차단 및 anon 공개 접근, 관리자/회원 분리, 게시글 CRUD, 댓글/답글 알림, 좋아요, 검색/정렬/페이지네이션, 성장 기록·사진 CRUD, 탈퇴 사전준비, 동시 업로드, Storage 실패 후 Auth 보존 및 재시도, 타 회원 답글/사진 보존, 모바일 가입/동의·프로필과 관리자 접근거부, 데스크톱 비밀번호 재설정/로그인, 합성 DB/Auth/Storage 새 프로젝트 복구가 통과했다. Storage image pull 중 ECR rate limit 재시도가 있었지만 컨테이너 pull과 테스트는 완료했다.

운영 반영 체크리스트:
- [ ] Supabase 무료 플랜의 백업/복원 가능 범위, 저장 공간, 프로젝트 수, 보존 기간을 확인한다.
- [ ] 운영 함수 정의는 확인했다. 운영 Storage API의 GUC 설정/삭제 동작은 비운영 환경에서 같은 Storage 버전으로 대조하고, 앱에 노출된 RPC가 이 GUC를 임의 설정할 수 있는 경로가 없는지 검토한다.
- [ ] 정책 결정(아래)을 확정하고 privacy/terms/support 절차와 사용자 안내에 반영한다.
- [ ] 개발 브랜치 최종 커밋의 CI가 통과하고 복구 리허설 로그가 모두 성공했는지 확인한다.
- [ ] 읽기 전용 운영 preflight JSON을 검토하고 운영과 분리된 백업/복원 지점을 만든 뒤 001~009 적용 계획을 다시 검토한다. 실제 적용은 별도 승인과 운영 창구 지정 후에만 진행한다.
- [ ] 적용 실패 시 앱 배포를 멈추고 Vercel 코드는 이전 배포로 되돌릴 수 있으나, DB 익명화나 Storage 파일 삭제는 코드 롤백으로 복구되지 않는다는 점을 운영 절차에 명시한다.
- [ ] 자동 탈퇴는 별도 승인 후에만 활성화하며, 실패/재시도 큐와 담당자 알림을 먼저 준비한다.

## 7. 사용자 결정이 필요한 운영정책 — 권고안

1. **GAMELOG 리뷰 보존:** 권고는 탈퇴 시 Auth FK에 따라 해당 계정의 과거 게임 리뷰도 삭제된다는 점을 데이터 보존 정책에 명시하고, 서비스 운영자가 데이터 목적상 유지할 필요가 있는지 결정하는 것이다. 현 FK가 cascade이므로 보존을 택한다면 별도의 승인된 스키마 설계가 필요하다.
2. **차단 범위:** 권고는 차단한 로그인 회원에게만 상대 게시글/댓글/댓글 알림을 숨기고, 비회원에게 공개 게시물은 계속 공개하는 것이다. 차단당한 회원의 공개 콘텐츠를 전역 삭제/비공개 처리하는 정책은 적용하지 않는다.
3. **탈퇴 시 커뮤니티 기록:** 권고는 게시글과 댓글/답글은 남기되 작성자 ID·닉네임·본문의 개인정보를 비식별화하고, 다른 회원의 댓글/답글과 사진은 보존하는 현재 개인정보 우선 방식을 유지하는 것이다.
4. **사진 삭제 후 Auth 삭제 실패:** 권고는 사진 삭제 결과를 재시도 상태로 저장하고 운영자에게 알리며, “계정은 남고 사진은 일부 제거됐을 수 있음”을 지원 절차에 명시하는 것이다. 사용자가 사진 복원을 요구할 수 있으면 삭제 전에 파일 백업이 성공해야 완료 상태로 전환하는 정책을 선택한다.
5. **보유·백업 기간:** 권고는 신고/차단·탈퇴 작업 감사 데이터와 백업 속 개인정보의 보관 목적·기간·삭제 시점을 구체화하는 것이다. 현재 백업 보존/실제 법률 준수에 대한 판단은 하지 않았다.
6. **세션 중단:** 권고는 탈퇴 시작 즉시 앱 쓰기를 막고 클라이언트 로그아웃을 시도하되, JWT 만료 전까지 남는 제한을 안내하며 완료 응답 전에는 보호되지 않은 세션이 남지 않도록 서버 정책을 점검하는 것이다.
7. **운영 담당과 복구 목표:** 권고는 탈퇴 실패 문의 담당자, 무료 범위에 맞는 백업 간격, 실측 복구 목표(RPO/RTO)를 정하고 합성 리허설 후 승인하는 것이다.

현 시점 권고: **운영 배포/마이그레이션/자동 탈퇴 활성화는 보류.** CI #78~#80은 개발 브랜치 격리 검증이다. 운영 Storage 보호 함수 정의는 확인됐으나 운영 API 동작, 실제 운영 백업 및 복원, 사용자 정책 결정이 남아 있다. 운영자가 별도로 승인하기 전에는 어떤 운영 반영도 하지 않는다.


## 2026-11-30 후속 정책·복구 검증 부록

이 부록은 앞선 기록 중 탈퇴 요청 후 쓰기/세션 및 복구 범위 설명을 현재 개발 검증으로 갱신한다. 운영 DB/Auth/Storage는 조회·변경하지 않았다.

### 보안·정책 검증

- 제공된 운영 storage.protect_delete 정의는 supabase_storage_admin 소유, SECURITY DEFINER=false이며 storage.allow_delete_query가 정확히 true가 아니면 42501로 거부한다. 함수만으로 GUC 설정 권한자는 알 수 없다. 개발 CI에서 합성 객체의 직접 SQL DELETE 거부와 Storage API .remove 성공을 시험한다. 운영 API 호출이나 GUC true 우회는 하지 않는다. 권한 있는 DB role/RPC가 GUC를 설정할 수 있으면 우회 위험이 있으므로 운영 SQL/RPC에서는 GUC를 설정하지 않고 Storage API만 사용해야 한다.
- 새 009은 pending 탈퇴 요청을 대기부터 데이터/Auth 프로필/Storage 쓰기 잠금으로 취급하고 회원의 요청 취소 권한을 제거한다. 탈퇴 요청 후 현재 브라우저는 로그아웃하고 완료/대기 안내를 보인다. CI에서 A의 데이터 쓰기, Storage 업로드, Auth metadata 수정 및 직접 요청 취소를 시도해 거부되는지 검사한다. 다른 기기의 기존 JWT 읽기 권한은 Auth 삭제 또는 JWT 만료까지 남을 수 있다.
- GAMELOG reviews.user_id의 실제 운영 ON DELETE CASCADE 메타데이터를 합성 fixture에 반영했다. 탈퇴 합성 A가 Auth 삭제되면 해당 리뷰 행도 cascade로 삭제되는지 검사한다. 실제 리뷰 데이터는 조회하거나 지우지 않았다.
- 운영정책 문서 버전은 2026-11-30이다. 탈퇴 데이터, anonymous placeholder, GAMELOG 리뷰 삭제, 차단과 비회원 공개, 신고 10건/시간, backup 목표를 맞췄다. 하루/30일은 아직 목표이며 실제 제공 보장이 아니다.

### 복구 범위와 무료 절차

Supabase Free는 자동 일일 백업이 제공되지 않는다. [Free 백업 FAQ](https://supabase.com/kb/faqs/platform/free-plan-backups). CLI DB dump는 관리형 Auth/Storage 스키마를 제외하고, Storage file bytes는 DB 백업에 들어가지 않는다. [DB backup guide](https://supabase.com/docs/guides/platform/backups), [Storage object download](https://supabase.com/docs/guides/storage/management/download-objects). 준비안은 승인 후 암호화 로컬 BitLocker, 매일 Task Scheduler, 30일 회전, 같은 시점 DB/Auth manifest/Storage files+SHA-256, 주기적 격리 복구다. 승인된 free offsite 저장소와 실제 운영 복구점은 아직 없다.

CI 합성 복구는 Auth ID 2개, posts, parent/reply, GAMELOG review, tortoise/growth, 게시글/성장 사진을 두 개의 loopback Supabase 환경 사이에 복원한다. 지원 Auth Admin API의 createUser에 원래 UUID를 지정하여 합성 복구에서 같은 Auth ID를 재생성하고 FK·사진 경로·파일 바이트를 확인한다. 이 API가 실운영 복구에서도 동일하게 동작하는지/정책상 허용되는지, password hashes와 sessions 복원은 검증하지 않았다. UUID 지정이 실패하는 경우에는 crosswalk 경로가 필요하다. 실운영 복구와 RPO/RTO를 보장하지 않는다.

탈퇴 자료가 백업에 최대 30일 남을 수 있으므로 목적, 적법한 보유 근거, 분리 저장, 접근자, 복구 후 탈퇴 재적용과 만료 파기 책임을 확정해야 한다. 개인정보 보호법 제21조는 목적 달성/보유기간 경과 자료의 파기와 법령상 별도 보존 자료의 분리 관리를 규정한다. [국가법령정보센터](https://www.law.go.kr/lsLinkProc.do?joNo=002100&lsClsCd=L&lsNm=%EA%B0%9C%EC%9D%B8%EC%A0%95%EB%B3%B4+%EB%B3%B4%ED%98%B8%EB%B2%95&mode=11). 문구와 백업 설계는 운영자 및 필요한 개인정보/법률 검토 후 확정한다.

### 장애 대응 및 승인 판단

탈퇴 장애 시 자동 처리를 끄고 pending 상태를 보존한다. Storage DB 테이블 직접 삭제나 GUC 우회를 하지 않는다. 소유권이 의심되는 파일은 멈춘다. 익명화 이후 오류는 원문을 복원하지 않고 같은 승인된 요청을 서버에서 재시도한다. 사진 일부가 이미 삭제되었을 수 있고 사이트 롤백으로 복구되지 않음을 사용자에게 안내한다. 상세 절차는 [탈퇴 운영 문서](./withdrawal.md).

009은 managed auth.users에 UPDATE trigger를 추가하는 후보이므로, 별도 동등 환경에서 metadata update, 로그인/토큰 갱신, 탈퇴처리 간 호환성을 CI로 확인한다. 운영에는 적용하지 않았다. 최신 CI가 성공하면 개발 브랜치 코드 검토가 가능하지만 운영 배포 승인 상태는 아니다. 무료 자동 백업/안전한 원격 보관, 운영 Auth ID 보존, 실제 복구점, 법률 검토, 운영 Storage API 호출은 미확인/미실행이다. 운영 반영 전 checklist와 다섯 개 독립 승인 칸은 docs/operational-approval.md에 작성했다.


## 2026-11-30 최종 후속 검증

### 선행 검증 — CI #88 (이후 CI #94에서 보강)

격리 로컬 Supabase(Auth, Storage API, PostgREST)에서 001~009를 적용하고 앱 build/type-check, dependency audit, ESLint, 회귀 시나리오를 성공했다. 전체 운영 스키마를 그대로 복제한 것이 아니라 제공된 읽기 전용 운영 metadata로 구성한 production-shaped fixture라는 제한은 유지된다.

- Storage 보호: 합성 파일 업로드, postgres SQL role의 직접 storage.objects DELETE가 제공된 protect_delete와 같은 default GUC 조건에서 42501로 거부, Storage API remove 후 실제 파일 미존재 확인. GUC=true로 우회 시도는 하지 않았다.
- 신고 시간당 10건/중복 제한/신고자 정보 보호, block 방향 분리, 비회원 공개 열람, 관리자 moderation과 일반 회원 거부, 게시글 CRUD/검색/정렬/페이지네이션/좋아요/댓글·답글 알림, growth/photo CRUD가 통과했다.
- 탈퇴 요청 대기부터 post/comment/growth/like/report/block, Storage 업로드, Auth metadata 변경, 새 로그인을 거부했고 직접 취소 API는 42501 또는 빈 결과로 차단됐다. UI는 queued 응답 후 로컬 로그아웃 및 pending 안내를 표시했다. 이미 열려 있는 타 기기의 JWT로 인증 상태 조회가 남을 수 있으나 가드된 쓰기는 거부된다.
- 실제 Supabase Storage API 삭제 실패 주입 시 Auth 사용자는 보존되고 재시도 후 완료됐다. 기존 direct Auth 삭제 경로는 준비된 요청이 없으면 거부됐다. A의 단독 댓글·본문·사진·성장/개체·리뷰 삭제, 다른 회원의 답글/사진 보존이 통과했다.
- 모바일 가입·약관 동의·프로필, 게시글/사진/수정/삭제·댓글/답글/좋아요·성장기록·가이드와 관리자 권한 화면, 데스크톱 비밀번호 재설정/로그인이 통과했다.
- 백업 복구는 서로 다른 두 loopback Supabase 프로젝트에서 합성 Auth A/B UUID, 게시글, 부모 댓글/타 회원 답글, GAMELOG 리뷰, tortoise/growth, 게시/성장 사진을 재생성했다. createUser id override로 합성 Auth UUID를 보존하고 FK/parent/tortoise/Storage 경로 및 파일 바이트를 확인했다. 별도 recovery_probe schema/data CLI dump도 신선한 프로젝트에 복원됐다.

CI #82~#87의 실패는 새 테스트의 임시 버킷 충돌, fixture 기본 키/SDK 응답 기대, 합성 데이터 fixture 참조·이메일 작성 문제였다. 실패를 확인할 때마다 fixture/test만 수정했으며 최종 #88에서 통합 전체가 성공했다. 해당 실패는 운영 DB/회원 변경 또는 서비스 회귀가 아니었다.

### 변경 파일

- 기능/정책: app/login/page.tsx, app/privacy/page.tsx, app/terms/page.tsx, components/member-safety.tsx
- 개발 migration: supabase/migrations/009_pending_withdrawal_lock.sql
- 검증: tests/supabase/fixture.sql, tests/supabase/live.mjs, tests/supabase/backup-restore.mjs, tests/supabase/storage-protection.mjs, tests/supabase/run.sh
- 운영 문서: docs/release.md, docs/withdrawal.md, docs/web-final-audit.md, docs/operational-approval.md

### 운영에 남은 검증과 위험

1. 운영 DB/Auth/Storage 백업을 실행하지 않았고 실제 운영 복구점은 없다. Free 플랜 자동 일일 백업도 없다. 하루/30일은 후보 목표이며 안전한 무료 오프사이트 보관, 자동 실패 알림, 실측 RPO/RTO는 마련되지 않았다.
2. CI는 local Supabase version에서 Auth trigger를 확인했다. 운영의 실제 Auth version에 009를 적용하는 일은 승인 후 별도 동등 프로젝트에서 재검증해야 한다. 운영 Storage API 호출/권한과 GUC를 설정할 수 있는 모든 함수·role의 전체 목록은 직접 검증하지 않았다. 애플리케이션 코드 검색에서는 GUC 설정 호출을 찾지 못했다.
3. 익명화 뒤 파일 삭제가 성공하고 Auth 삭제가 실패하면 데이터 원문은 복구되지 않고 사진 일부가 없어질 수 있다. 동일 요청을 수동 재시도해야 하며 파일 원본 백업이 없다면 사진 복구는 불가능하다.
4. 현재 브라우저 로컬 세션은 로그아웃하지만 이미 발급된 다른 기기 JWT를 즉시 revoke 하지는 않는다. 제한 트리거는 앱 데이터/Auth profile/photo 쓰기를 거부한다. 삭제 전까지 공개 게시물 및 일반 허용 읽기는 남을 수 있다.
5. 합성 UUID 보존 테스트는 성공했지만 운영계정·Auth password hashes/세션의 실제 export/restore를 시험하지 않았다. 새 계정으로 만든 경우 비밀번호 재설정 절차가 필요하다.
6. 약관/개인정보 문서와 가입 버전은 2026-11-30으로 맞췄다. 기존 회원에게 개정 고지/재동의가 필요한지, 백업 중 개인정보 보관 근거와 분리보관/파기 절차는 운영자가 확정하고 필요한 개인정보·법률 검토를 받아야 한다.

**이전 검토 의견(현재 갱신됨):** 개발 브랜치의 선행 기술 검증은 #88 통과. 코드 검토와 개발 브랜치 검증은 완료했으나 운영 migration/main merge/배포/자동 탈퇴 활성화는 보류한다. Supabase SQL Editor에서 preflight를 실행하고 결과를 검토한 뒤에만 운영 metadata 호환성 판정을 갱신한다. 무료 운영 백업·실제 복구점, 운영 Auth/Storage 동등 환경 검증, 개인정보 백업 보유 정책과 담당자가 확정되어야 한다. 승인 체크와 서명 칸은 docs/operational-approval.md에 있다.

### 운영 스키마 사전점검 SQL

사용자가 2026-11-30 대화에서 운영 catalog JSON을 제공했으므로 이를 기준선으로 재사용한다. 해당 결과에는 기존 `reviews` 및 tortoise 테이블/열, RLS, FK·제약·인덱스, 정책·역할/열 권한, 주요 RPC 정의/권한, trigger 목록과 Storage bucket 설정이 포함됐다. `validate_tortoise_reply()`와 `storage.protect_delete()`의 본문도 별도로 제공됐다. 최신 `supabase/migration_preflight.sql`은 001~009에서 추가한 `lt_*` 오브젝트 및 적용 버전 이력 등 기존 JSON에 없는 항목을 위한 보완 자료다. CI는 이를 합성 loopback DB에서 검증했으나 새 SQL을 운영에서 실행하지 않았다. 실제 회원정보·행 데이터·비밀키·Storage 파일 경로를 조회하지 않는다.


## 2026-11-30 최종 마감 갱신

이 절은 앞선 요약을 갱신한 기록이다. 기능 검증 SHA `dabd4606d6575e137adfc655e17f23f70f6eee06`의 CI #98, 운영 metadata 상태를 갱신한 CI #100, 현재 기준 HEAD `a9757efff1d649b006897f761a3f62d7f57f4cc3`의 CI [#101](https://github.com/3254lee-coder/gamelog/actions/runs/46340438969)이 모두 성공했다. 저장소 전용 `AGENTS.md`를 추가했으며 이 문서에서 최신 개발 규칙과 9단계 진행표를 관리한다.

### 완료

- 009 pending 잠금 범위를 게시글·댓글·거북이·성장·좋아요·신고·차단에 더해 `reviews`, 알림 `read_at`, 관리자 고정 게시글, Storage 사진 `DELETE`까지 확장했다. service_role의 처리 과정은 DELETE OLD row를 통과시켜 승인된 서버 탈퇴 재시도를 유지한다.
- CI에서 보류 중인 일반 회원의 리뷰 추가/수정, 알림 읽음 상태 변경, 본인 사진 삭제를 거부하고 기존 사진이 남는지 확인했다. 대기 중인 관리자 공지 고정도 거부됐다. 확인된 CI 출력: “pending withdrawal blocks notification, GAMELOG review and Storage delete writes”, “pending administrator cannot mutate pinned notices”.
- Storage 보호: 실제 Storage API로 합성 파일을 올리고, 직접 SQL DELETE는 운영에서 제공된 함수의 기본 GUC 조건에서 42501로 차단됨을 재현했다. 그 뒤 Storage API 삭제가 성공했다. 탈퇴 pending 회원의 본인 사진 API 삭제는 거부·사진 보존, 서비스 처리자의 재시도 삭제는 탈퇴 흐름 안에서 통과했다.
- 처리 중 storage/API 실패 후 Auth를 보존하고 같은 요청을 재시도하는 흐름, A의 GAMELOG 리뷰 cascade, 사생활 자료·원문·개인 사진/성장·거북이 삭제, 다른 회원의 답글·게시글·사진 보존을 통과했다.
- 두 loopback Supabase 프로젝트 사이 합성 복구에서 A/B의 지정 UUID, 게시글/부모 댓글/타 회원 답글, GAMELOG 리뷰, turtle/growth 외래키 관계, Storage 경로와 SHA-256 파일 바이트를 확인했다. 별도의 CLI custom schema/data 복구도 새 로컬 스택에서 성공했다.
- 신고 10건/시간, 차단한 로그인 회원의 직접 API/연결 알림 숨김과 비회원 공개 열람, 관리자/일반회원 권한, 검색·정렬·페이지네이션, 글·댓글·답글·좋아요·알림·성장기록 회귀, 모바일 웹·데스크톱 화면 회귀, audit/ESLint/TypeScript/Next build가 통과했다.
- 개인정보처리방침과 이용약관은 사용자가 확정한 GAMELOG 리뷰 삭제, 본문/사진 삭제 및 답글 관계용 익명 placeholder, 블록/게스트 정책, 신고 제한, 탈퇴 pending write-lock/logout, 잠정 백업 목표와 일치한다.

### 백업·장애 운영안

무료 실행안은 승인 후 Windows BitLocker 암호화 볼륨, 일일 Task Scheduler, 30일 회전, 동일 시점의 DB dump/Auth manifest/Storage 파일·경로·bucket 설정·SHA-256 manifest를 묶는 방식으로 문서화했다. Supabase Free는 자동 일일 백업이 없으므로 일정·실패 알림·실제 백업을 아직 운영하지 않았다. 무료 오프사이트 위치가 개인정보 보호·용량·접근통제 면에서 승인되지 않아 컴퓨터 분실에 대비한 사본은 없다. 실제 운영 복구점/RPO/RTO도 없다.

탈퇴 장애 시 자동 처리를 끄고 요청/잠금 상태를 보존한다. 소유권이 확인된 Storage API 항목만 재시도한다. 사진 일부 삭제 후 Auth 삭제가 실패해도 원문을 재구성하거나 잠금을 지우지 않고 동일 요청을 재시도한다. 결과가 불명확하면 수동 변경을 멈추고 Auth 상태와 Storage 상태를 확인한다. DB SQL로 Storage object를 삭제하거나 GUC를 설정하지 않는다. 사진이 이미 지워졌으면 원본 백업이 없는 한 복원할 수 없다. 담당자와 응답 SLA는 별도 지정이 필요하다.

### 최신 운영 metadata와 미검증 위험

기존 운영 catalog JSON과 두 trigger 함수 본문은 사용자 제공 자료를 재사용해 baseline 검토를 완료했다. 이 자료에 없는 신규 `lt_*` objects, 001~009 적용 이력 및 현재 managed-service 버전은 운영에서 재조회되지 않아 미검증이다. 별도 Supabase 권한 연결 전에는 같은 자료를 다시 요청하지 않는다. `storage.protect_delete()` 원문은 `supabase_storage_admin` 소유, SECURITY DEFINER=false, GUC가 true가 아니면 SQLSTATE 42501을 반환한다.

다음은 완료로 간주하지 않는다.

1. 실제 운영 Storage API 성공/실패 주입, GUC=true를 이용한 SQL 경로, 운영 SQL/RPC 중 GUC를 설정할 수 있는 전체 주체를 실험하지 않았다. 저장소 검색에서는 `storage.allow_delete_query` 설정을 찾지 못했다. 함수 본문만으로 GUC 쓰기 권한까지 제한되는지 보장할 수 없으므로 DB 접근은 신뢰된 role로 제한하고 Storage 삭제는 API만 사용한다.
2. 009 Auth UPDATE trigger와 RLS 변경은 local Supabase 버전에서 검증했다. 운영 managed Auth/Storage 버전과 완전히 같은 분리 프로젝트에서의 마이그레이션/실API 검증은 아직 없다.
3. 실제 운영 DB/Auth/Storage 백업과 실제 restore point는 없다. Free의 자동 백업 및 승인된 무료 offsite가 없고 backup의 개인정보 보유 근거/파기 책임도 확정되지 않았다.
4. pending 중 현재 기기 로그아웃 및 새 로그인 거부와 가드된 쓰기 차단은 시험했지만 이미 발급된 타 기기 JWT를 즉시 전역 revoke하지 않는다. 삭제 완료 또는 토큰 만료 전 일부 허용 읽기는 가능할 수 있다.
5. Storage 사진 삭제 후 Auth 삭제가 실패하면 사진 바이트 손실이 발생할 수 있다. 재시도는 합성 환경에서 가능했지만 실제 사진 복구는 백업점이 있어야 한다. 복구 후 과거 탈퇴 상태를 재적용해야 한다.
6. Auth UUID 지정 복구는 합성에서 성공했다. 운영 계정 비밀번호 해시, 기존 세션·JWT 재생성/복구는 검증하지 않았고 재설정 절차가 권고된다.
7. 개인정보 백업 보유·파기 법률 검토, 기존 회원 공지/재동의, 비취소 요청의 운영상 철회 예외, 장애 담당자/SLA가 남아 있다.

### 결론 및 승인 게이트

기술 변경은 `dev/web-readiness`에만 있다. CI #94 성공으로 코드 검토용 결과는 준비됐으나 운영 반영 가능 판정은 보류한다. 운영과 동등한 분리 Supabase 검증, 실제 승인된 backup/restore point, 개인정보·오프사이트 보유 정책, 운영 담당자, 기존 회원 재동의 정책이 해결돼야 한다. [운영 승인서](./operational-approval.md)의 별도 체크와 승인 없이는 운영 DB 변경·실회원 삭제·`main` 병합·Vercel 운영 배포·자동 탈퇴 활성화를 하지 않는다.


## 2026-12-01 검증 추가 기록

이 부록은 본문의 과거 기준일·CI 번호를 당시 기록으로 보존하면서 현재 상태를 추가한다.

- 검증 대상 기능 코드 SHA: `3a92e8abaafc96fb036f2bb654c1f9ed8cf42382`. GitHub Actions CI #155 성공 ([실행 기록](https://github.com/3254lee-coder/gamelog/actions/runs/46606134754)). 테스트는 합성 데이터만 사용한 격리 로컬 Supabase다.
- 같은 SHA의 Vercel Preview는 READY로 빌드됐으나 브라우저 점검에서 홈페이지 인기·최신 게시물 데이터 로드가 실패했다. 커뮤니티 목록은 빈 목록 상태를 표시했고 로그인·회원가입 화면은 렌더링됐다. 실제 가입·이메일 전달·redirect 왕복은 실행하지 않았다.
- 별도 관리형 테스트 Supabase에는 001~010 이력이 기록돼 있으나, 현재 앱이 기대하는 홈페이지 데이터 구성요소와 사진 버킷 구성이 갖춰지지 않아 Preview의 실제 API 연결을 완료 판정할 수 없다. 테스트 계정이나 Storage 객체를 추가 생성하지 않았다.
- 원장/복구 관련 추가 로컬 단위시험 5개가 통과했다. 로컬 통합 테스트 설치는 Windows sandbox의 pnpm symlink 권한 오류 및 테스트 패키지 의존성 미설치로 실행되지 않았다. CI #155의 통합 성공과 이 로컬 결과는 구분한다.
- 원장과 checkpoint가 같은 기기/복원 경계에 함께 있을 때 동시 롤백을 막는 독립 외부 witness는 아직 없다. fail-closed 보호는 유지하며 자동 탈퇴는 운영에 활성화되지 않았다.
- 본 점검은 운영 DB/Auth/Storage, 실제 회원, main 또는 운영 배포를 변경하지 않았다. Preview 데이터 흐름, 실제 Auth/Storage API 및 운영 데이터 복원은 미검증이며, 운영 반영 준비 완료로 판단하지 않는다.
