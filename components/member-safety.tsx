"use client";
import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { getSupabase } from "@/lib/supabase";
import { PUBLIC_CONTACT_EMAIL } from "@/lib/signup-policy";

const enabled = process.env.NEXT_PUBLIC_MEMBER_SAFETY === "true";
const Context = createContext({
  userId: "",
  blocked: [] as string[],
  reload: () => {},
});
export const useSafety = () => useContext(Context);
export function SafetyProvider({ children }: { children: ReactNode }) {
  const [userId, setUser] = useState(""),
    [blocked, setBlocked] = useState<string[]>([]),
    [version, refresh] = useState(0);
  useEffect(() => {
    const db = getSupabase();
    if (!enabled || !db) return;
    const { data } = db.auth.onAuthStateChange((_event, session) =>
      setUser(session?.user.id ?? ""),
    );
    return () => data.subscription.unsubscribe();
  }, []);
  useEffect(() => {
    let active = true;
    setBlocked([]);
    const db = getSupabase();
    if (userId && db)
      void db
        .from("lt_blocks")
        .select("member_id")
        .then(({ data }) => {
          if (active) setBlocked((data ?? []).map((row) => row.member_id));
        });
    return () => {
      active = false;
    };
  }, [userId, version]);
  return (
    <Context.Provider
      value={{ userId, blocked, reload: () => refresh((v) => v + 1) }}
    >
      {children}
    </Context.Provider>
  );
}
export function SafetyActions({
  kind,
  id,
  author,
}: {
  kind: "post" | "comment";
  id: string;
  author: string | null;
}) {
  const { userId, reload } = useSafety();
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  if (!enabled || !userId || userId === author) return null;
  async function act(action: "member" | "block" | "content") {
    const db = getSupabase();
    if (!db || busy) return;
    const reason =
      action === "block"
        ? ""
        : window.prompt("신고 사유를 입력해 주세요 (최대 500자).")?.trim();
    if (action !== "block" && reason === undefined) return;
    if (action !== "block" && (!reason || reason.length > 500)) {
      setMessage("신고 사유를 1~500자로 입력해 주세요.");
      return;
    }
    if (
      action === "block" &&
      !window.confirm("이 회원의 글과 댓글을 숨길까요?")
    )
      return;
    setBusy(true);
    try {
      const { error } =
        action === "block"
          ? await db.from("lt_blocks").insert({ member_id: author })
          : await db.from("lt_reports").insert({
              kind: action === "member" ? "member" : kind,
              target: action === "member" ? author : id,
              reason,
            });
      setMessage(
        error
          ? error.code === "PT429"
            ? "한 시간에 신고 10건까지 접수할 수 있습니다. 잠시 후 다시 시도해 주세요."
            : error.code === "23505"
            ? "이미 접수되었습니다."
            : "처리하지 못했습니다. 다시 시도해 주세요."
          : "처리되었습니다.",
      );
      if (!error && action === "block") reload();
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-3 py-2 text-xs">
      <button disabled={busy} onClick={() => act("content")}>
        신고
      </button>
      {author && (
        <>
          <button disabled={busy} onClick={() => act("member")}>
            회원 신고
          </button>
          <button disabled={busy} onClick={() => act("block")}>
            회원 차단
          </button>
        </>
      )}
      <span role="status">{message}</span>
    </div>
  );
}
const withdrawalMailto =
  `mailto:${PUBLIC_CONTACT_EMAIL}?subject=` +
  encodeURIComponent("LIKE TURTLE 회원 탈퇴 문의") +
  "&body=" +
  encodeURIComponent(
    "안녕하세요.\\nLIKE TURTLE 회원 탈퇴를 문의합니다.\\n\\n가입 이메일: \\n문의 내용: \\n\\n※ 비밀번호는 입력하지 마세요.",
  );

export function AccountSafety() {
  const { userId, blocked, reload } = useSafety();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  if (!enabled || !userId) return null;
  return (
    <section className="my-6 rounded-2xl bg-white p-5">
      <h2>계정 관리</h2>
      {blocked.map((id) => (
        <button
          key={id}
          className="block p-2"
          disabled={busy}
          onClick={async () => {
            const db = getSupabase();
            if (!db) return;
            setBusy(true);
            try {
              const { error } = await db
                .from("lt_blocks")
                .delete()
                .eq("member_id", id);
              if (error) setMsg("차단 해제에 실패했습니다.");
              else reload();
            } finally {
              setBusy(false);
            }
          }}
        >
          회원 {id.slice(0, 8)} 차단 해제
        </button>
      ))}
      <a
        className="inline-flex min-h-11 items-center rounded-xl border border-[#dce7d8] px-4 py-2 text-sm font-bold text-[#405a46]"
        href={withdrawalMailto}
      >
        회원 탈퇴 신청 이메일 작성
      </a>
      <p className="mt-2 text-sm leading-6">
        등록한 이메일 주소에서 탈퇴 의사와 본인 확인을 요청해 주세요. 운영자가 확인 후 기존 안전 삭제 절차로 처리합니다.
        이메일에 비밀번호를 포함하지 마세요.
      </p>
      <p role="status">{msg}</p>
    </section>
  );
}
export function ReportQueue() {
  const [rows, setRows] = useState<
      {
        id: string;
        kind: string;
        target: string;
        reason: string;
        status: string;
      }[]
    >([]),
    [msg, setMsg] = useState(""),
    [page, setPage] = useState(0),
    [version, setVersion] = useState(0),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    const db = getSupabase();
    if (enabled && db)
      void db
        .from("lt_reports")
        .select("id,kind,target,reason,status,created_at")
        .order("created_at", { ascending: false })
        .order("id")
        .range(page * 25, page * 25 + 24)
        .then(({ data, error }) => {
          if (active) {
            setRows(data ?? []);
            setMsg(error ? "조회에 실패했습니다." : "");
          }
        });
    return () => {
      active = false;
    };
  }, [page, version]);
  if (!enabled) return null;
  return (
    <section className="mt-6 rounded-2xl bg-white p-5">
      <h2>신고 관리</h2>
      {rows.map((row) => (
        <details key={row.id} className="my-3">
          <summary>
            {row.kind} · {row.status}
          </summary>
          <p className="break-all">대상 {row.target}</p>
          <p>{row.reason}</p>
          {["resolved", "dismissed", "pending"].map((v, i) => (
            <button
              className="mr-3"
              key={v}
              disabled={busy || v === row.status}
              onClick={async () => {
                const db = getSupabase();
                if (!db) return;
                setBusy(true);
                try {
                  const { data, error } = await db
                    .from("lt_reports")
                    .update({ status: v })
                    .eq("id", row.id)
                    .eq("status", row.status)
                    .select("id");
                  if (error || !data?.length)
                    setMsg("상태가 변경되었거나 처리할 수 없습니다.");
                  else setVersion((n) => n + 1);
                } finally {
                  setBusy(false);
                }
              }}
            >
              {["처리 완료", "기각", "접수"][i]}
            </button>
          ))}
        </details>
      ))}
      <button disabled={!page} onClick={() => setPage((n) => n - 1)}>
        이전
      </button>{" "}
      ·{" "}
      <button disabled={rows.length < 25} onClick={() => setPage((n) => n + 1)}>
        다음
      </button>
      <p role="status">{msg}</p>
    </section>
  );
}
