"use client";

import { useState, type FormEvent } from "react";
import { PUBLIC_CONTACT_EMAIL } from "@/lib/signup-policy";
import { getSupabase } from "@/lib/supabase";

export function SignupReview() {
  const [email, setEmail] = useState("");
  const [band, setBand] = useState("under14");
  const [authority, setAuthority] = useState(false);
  const [contract, setContract] = useState(false);
  const [privacy, setPrivacy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState("");
  const [status, setStatus] = useState("");

  async function review(decision: "approve" | "revoke" | "purge") {
    const db = getSupabase();
    if (busy || !db || (decision !== "purge" && !email.trim())) return;
    setBusy(true);
    setCode("");
    setStatus("");
    try {
      const { data, error } = await db.rpc("lt_review_minor_signup", {
        email_address: email.trim(),
        band,
        decision,
        authority_verified: authority,
        contract_consented: contract,
        privacy_consented: band === "under14" && privacy,
      });
      if (error) {
        setStatus("처리하지 못했습니다. 관리자 세션과 확인 항목을 점검해 주세요.");
        return;
      }
      if (decision === "approve" && typeof data === "string") {
        setCode(data);
        setStatus("확인된 법정대리인에게 가입 이메일로 사용할 코드를 안내하세요. 코드는 7일 동안 유효합니다.");
      } else {
        setStatus(decision === "revoke" ? "이 이메일의 미사용 미성년자 가입 승인을 회수했습니다." : "만료된 가입 코드를 정리했습니다.");
      }
      setAuthority(false);
      setContract(false);
      setPrivacy(false);
    } catch {
      setStatus("가입 요청을 처리하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  function approve(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void review("approve");
  }

  return (
    <details className="rounded-[22px] border border-[#e3e9df] bg-white p-4 sm:p-6">
      <summary className="cursor-pointer font-bold">미성년자 가입 확인</summary>
      <p className="mt-3 text-sm leading-6">문의 메일({PUBLIC_CONTACT_EMAIL})에서 법정대리권과 필요한 동의 회신을 확인한 뒤 코드를 발급합니다. 거절하거나 동의가 철회되면 미사용 코드를 회수하세요.</p>
      <form onSubmit={approve} className="mt-4 space-y-3 text-sm">
        <label className="block">가입 신청 이메일
          <input className="mt-1 block w-full max-w-sm rounded-lg border border-[#dce7d8] p-2" required type="email" maxLength={254} autoComplete="off" value={email} disabled={busy}
            onChange={(event) => {
              setEmail(event.target.value);
              setCode("");
              setAuthority(false);
              setContract(false);
              setPrivacy(false);
            }} />
        </label>
        <label className="block">연령대
          <select className="ml-2 rounded-lg border border-[#dce7d8] p-2" value={band} disabled={busy} onChange={(event) => {
            setBand(event.target.value);
            setCode("");
            setAuthority(false);
            setContract(false);
            setPrivacy(false);
          }}>
            <option value="under14">만 14세 미만</option>
            <option value="14to18">만 14~18세</option>
          </select>
        </label>
        <label className="block"><input required type="checkbox" checked={authority} disabled={busy} onChange={(event) => setAuthority(event.target.checked)} /> 법정대리권 확인</label>
        <label className="block"><input required type="checkbox" checked={contract} disabled={busy} onChange={(event) => setContract(event.target.checked)} /> 가입 계약에 대한 별도 동의 확인</label>
        {band === "under14" && <label className="block"><input required type="checkbox" checked={privacy} disabled={busy} onChange={(event) => setPrivacy(event.target.checked)} /> 개인정보 처리에 대한 별도 동의 확인</label>}
        <div className="flex flex-wrap gap-3">
          <button type="submit" disabled={busy} className="rounded-lg bg-[#668b6c] px-4 py-2 font-semibold text-white disabled:opacity-50">가입 코드 발급</button>
          <button type="button" disabled={busy || !email.trim()} onClick={() => void review("revoke")} className="rounded-lg border border-[#dce7d8] px-4 py-2 disabled:opacity-50">거절·철회로 코드 회수</button>
          <button type="button" disabled={busy} onClick={() => void review("purge")} className="rounded-lg border border-[#dce7d8] px-4 py-2 disabled:opacity-50">만료 코드 정리</button>
        </div>
        {status && <p role="status">{status}</p>}
        {code && <output className="block break-all select-all rounded-lg bg-[#edf5e8] p-3 font-mono">{code}</output>}
      </form>
    </details>
  );
}
