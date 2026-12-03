# 관리형 격리 Storage 정책 감사기록

2026-12-03 · `like-turtle-isolated-test` · 프로젝트 ref `ibytkmyneravfwfzmdbs`

## 정책 전후

정정 전 정책은 합성 기준선 `managed_synthetic_base_fixture` (`20261201051612`)에 기록돼 있다. `authenticated`의 허용형 SELECT이므로 게시글 연결 및 성장 사진 조회 정책과 OR로 결합됐다. 첫 관리형 시험에서 A의 미연결 사진에 서명 URL이 발급됐다.

```sql
create policy fixture_owner_select on storage.objects
for select to authenticated
using (owner_id = (select auth.uid())::text);
```

관리형 격리 이력 `restrict_fixture_owner_select_outside_app_buckets` (`20261203065609`)에서 기존 정책의 유형·표현식을 먼저 대조한 후 다음 변경을 적용했다.

```sql
alter policy fixture_owner_select on storage.objects
using (
  bucket_id not in ('tortoise-post-images', 'tortoise-growth-photos')
  and owner_id = (select auth.uid())::text
);
```

[격리 fixture 재현 SQL](../tests/managed-fixture/managed-fixture-storage-policy.sql)은 운영 migration 디렉터리 밖에 있다. Windows PostgreSQL 17.12의 새 루프백 DB에 최소 합성 기준선을 만들고 단일 트랜잭션으로 실행했다. 기준선 검사와 ALTER POLICY가 성공했고 catalog에 두 버킷 제외 조건이 반영됐다. 이 재현은 SQL에 한정한다. 실제 Storage API 증거는 아래 관리형 실행에서 재사용했다.

## 실제 시험 증거

배치 `lt-storage-rehearsal-6c978d80-7176-4069-856b-2670a656ebe3`. 정정 전 단계에서 관리자 화면으로 합성 계정을 준비하고 일반 A/B 로그인, 사진 업로드, 게시글 연결을 확인했다. 정정 후 기존 계정·사진·게시글을 재사용했다. 테스트 실행 종료 코드는 0이었다.

| 실제 역할 및 요청 | 결과 |
| --- | --- |
| A·B 일반 로그인과 분리된 세션 | 통과 |
| 연결된 공개 게시글 사진, A·B·비회원 | 서명 URL 발급 및 파일 바이트 대조 통과 |
| 미연결 게시글 사진, A·B·비회원 | 서명 요청 모두 거부 |
| 비공개 성장 사진 | A·B의 자기 사진만 서명 및 바이트 확인. 상대 회원과 비회원은 거부 |
| 직접 공개 URL, 타인 경로 업로드 | 모두 거부 |
| 기존 객체 보존 | 게시글 3개, 성장 4개. 정정 전후 집계 동일 |

운영 사전 검수는 [마이그레이션 런북](operational-migration-runbook.md)의 전체 정책 결합 기준을 적용한다. 시험 데이터·비밀·사용자 식별자는 감사 증거에 포함하지 않는다.
