"use client";

import Script from "next/script";
import { useEffect, useRef, useState } from "react";

const GOOGLE_CLIENT_ID = "202255257537-1hh08kuu26i33lkavgi4taunl5hje894.apps.googleusercontent.com";

type GoogleIdentity = {
  initialize(options: {
    client_id: string;
    nonce: string;
    callback: (response: { credential: string }) => void;
  }): void;
  renderButton(element: HTMLElement, options: { theme: "outline"; size: "large"; text: "signup_with" }): void;
};

export default function GoogleSignupButton({ busy, onCredential }: {
  busy: boolean;
  onCredential: (credential: string, nonce: string) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const callback = useRef(onCredential);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => { callback.current = onCredential; }, [onCredential]);

  useEffect(() => {
    if (!loaded || !container.current) return;
    const element = container.current;
    const identity = (window as Window & { google?: { accounts: { id: GoogleIdentity } } }).google?.accounts.id;
    if (!identity) return;
    let active = true;
    const nonce = Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) =>
      byte.toString(16).padStart(2, "0")).join("");
    void crypto.subtle.digest("SHA-256", new TextEncoder().encode(nonce)).then((digest) => {
      if (!active) return;
      const hashedNonce = Array.from(new Uint8Array(digest), (byte) =>
        byte.toString(16).padStart(2, "0")).join("");
      identity.initialize({
        client_id: GOOGLE_CLIENT_ID,
        nonce: hashedNonce,
        callback: ({ credential }) => {
          if (active) callback.current(credential, nonce);
        },
      });
      identity.renderButton(element, { theme: "outline", size: "large", text: "signup_with" });
    }).catch(() => { if (active) setFailed(true); });
    return () => {
      active = false;
      element.replaceChildren();
    };
  }, [loaded]);

  return (
    <>
      <Script src="https://accounts.google.com/gsi/client" onReady={() => setLoaded(true)} onError={() => setFailed(true)} />
      <div ref={container} inert={busy} aria-busy={busy} />
      {failed && <p role="status" className="text-sm">Google 가입 화면을 불러오지 못했습니다. 페이지를 새로고침하거나 이메일로 가입해 주세요.</p>}
    </>
  );
}
