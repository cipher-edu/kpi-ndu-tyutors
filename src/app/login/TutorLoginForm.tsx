"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Alert, Button, cn, FieldRow, Icon, Input } from "@/components/ui";
import { HemisLoginButton } from "./HemisLoginButton";
import { mmss, TUTOR_LOGIN_TEXT as T } from "./messages";

/*
 * Tyutor login/parol (zaxira, UX §4.1.1, ARCHITECTURE §4.3) — `POST /api/auth/tutor/login {login,password}`.
 * - Parol faqat input'da; hech qayerda saqlanmaydi/loglanmaydi; xatodan keyin tozalanadi.
 * - 429 (RATE_LIMIT/LOCKED/HEMIS_CAPTCHA): forma `Retry-After` taymeri tugaguncha bloklanadi, HEMIS (OAuth) tugmasi ajratiladi.
 *   Avtomatik qayta yuborish YO'Q (BRIEF qoida 5). Sahifa yangilansa forma ochiladi, lekin server yana 429 qaytaradi.
 * - Ikki marta yuborish bloklangan (`busy`).
 */

type Problem =
  | { kind: "invalid" }
  | { kind: "rate"; until: number }
  | { kind: "captcha"; until: number | null }
  | { kind: "text"; text: string; tone: "danger" | "warning"; requestId?: string };

type ErrorBody = { error?: { code?: string; message?: string; requestId?: string; details?: { reason?: string }; reason?: string } };

export function TutorLoginForm({ next, hemisHref, defaultOpen = false }: { next: string; hemisHref: string; defaultOpen?: boolean }) {
  const id = useId();
  const [open, setOpen] = useState(defaultOpen);
  const [busy, setBusy] = useState(false);
  const [showPw, setShowPw] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const pwRef = useRef<HTMLInputElement>(null);
  const loginRef = useRef<HTMLInputElement>(null);
  const hemisRef = useRef<HTMLAnchorElement>(null);
  const alertRef = useRef<HTMLDivElement>(null);

  const until = problem && (problem.kind === "rate" || problem.kind === "captcha") ? problem.until : null;
  const remaining = until ? Math.max(0, (until - now) / 1000) : 0;
  const locked = (problem?.kind === "captcha" && (until === null || remaining > 0)) || (problem?.kind === "rate" && remaining > 0);

  useEffect(() => {
    if (!until) return;
    const h = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(h);
  }, [until]);

  useEffect(() => {
    if (!problem) return;
    if (problem.kind === "captcha" || problem.kind === "rate") hemisRef.current?.focus();
    else if (problem.kind === "invalid") pwRef.current?.focus();
    else alertRef.current?.focus();
  }, [problem]);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || locked) return;
    const fd = new FormData(e.currentTarget);
    const login = String(fd.get("login") ?? "").trim();
    const password = String(fd.get("password") ?? "");
    if (!login || !password) {
      setProblem({ kind: "text", tone: "danger", text: T.VALIDATION });
      (login ? pwRef : loginRef).current?.focus();
      return;
    }
    setBusy(true);
    setProblem(null);
    let res: Response;
    try {
      res = await fetch("/api/auth/tutor/login", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        credentials: "same-origin",
        cache: "no-store",
        body: JSON.stringify({ login, password }),
      });
    } catch {
      setBusy(false);
      setProblem({ kind: "text", tone: "danger", text: T.NETWORK });
      return;
    }
    if (pwRef.current) pwRef.current.value = "";
    const body = (await res.json().catch(() => null)) as (ErrorBody & { data?: { redirect?: string; status?: string } }) | null;

    if (res.ok) {
      const target = body?.data?.status === "active" && next ? next : (body?.data?.redirect ?? "/");
      // To'liq yuklash: yangi sessiya cookie bilan server qobig'i chiziladi
      window.location.assign(target.startsWith("/") && !target.startsWith("//") ? target : "/");
      return;
    }
    setBusy(false);
    const code = body?.error?.code;
    const reason = body?.error?.details?.reason ?? body?.error?.reason;
    const retryAfter = Number(res.headers.get("Retry-After"));
    const untilTs = Number.isFinite(retryAfter) && retryAfter > 0 ? Date.now() + retryAfter * 1000 : null;
    setNow(Date.now());

    if (code === "INVALID_CREDENTIALS") return setProblem({ kind: "invalid" });
    if (code === "HEMIS_CAPTCHA") return setProblem({ kind: "captcha", until: untilTs });
    if (code === "RATE_LIMIT" || code === "LOCKED" || res.status === 429) return setProblem({ kind: "rate", until: untilTs ?? Date.now() + 60_000 });
    if (code === "HEMIS_UNAVAILABLE") return setProblem({ kind: "text", tone: "danger", text: T.HEMIS_UNAVAILABLE });
    if (code === "FORBIDDEN" && reason === "NOT_PARTICIPANT") return window.location.assign("/pending?reason=not_participant");
    if (code === "FORBIDDEN" && reason === "BLOCKED") return setProblem({ kind: "text", tone: "danger", text: T.BLOCKED });
    if (code === "VALIDATION") return setProblem({ kind: "text", tone: "danger", text: T.VALIDATION });
    setProblem({ kind: "text", tone: "danger", text: T.GENERIC, requestId: body?.error?.requestId });
  }

  const captcha = problem?.kind === "captcha";
  const rate = problem?.kind === "rate";

  return (
    <div className="mt-6">
      <div className="flex items-center gap-3 text-xs text-subtle" aria-hidden>
        <span className="h-px flex-1 bg-line" />
        yoki
        <span className="h-px flex-1 bg-line" />
      </div>

      {captcha || rate ? (
        <div className="mt-4 flex flex-col gap-3">
          <Alert tone="warning" title={captcha ? T.CAPTCHA_TITLE : undefined}>
            {captcha ? T.CAPTCHA_TEXT : T.RATE_LIMIT(mmss(remaining))}
          </Alert>
          <HemisLoginButton ref={hemisRef} href={hemisHref} />
          {captcha && until && remaining > 0 ? <p className="te-num text-center text-xs text-muted">{T.CAPTCHA_RETRY(mmss(remaining))}</p> : null}
        </div>
      ) : null}

      <button
        type="button"
        aria-expanded={open}
        aria-controls={`${id}-panel`}
        onClick={() => setOpen((o) => !o)}
        className="mt-4 flex w-full items-center gap-2 rounded-md py-1.5 text-sm font-medium text-fg hover:text-primary"
      >
        <Icon name="chevronRight" size={16} className={cn("transition-transform motion-reduce:transition-none", open && "rotate-90")} />
        Tyutor login/parol bilan kirish
        {locked ? <span className="text-xs font-normal text-subtle">(vaqtincha o&apos;chirilgan)</span> : null}
      </button>

      <div id={`${id}-panel`} hidden={!open}>
        <form onSubmit={onSubmit} noValidate aria-busy={busy || undefined} className="mt-2 flex flex-col gap-4 rounded-lg border border-line bg-surface-2 p-4">
          {problem && (problem.kind === "invalid" || problem.kind === "text") ? (
            <div ref={alertRef} tabIndex={-1} className="outline-none">
              <Alert tone={problem.kind === "invalid" ? "danger" : problem.tone} role="alert">
                {problem.kind === "invalid" ? T.INVALID_CREDENTIALS : problem.text}
                {problem.kind === "text" && problem.requestId ? <span className="te-num mt-1 block text-xs text-subtle">ID: {problem.requestId}</span> : null}
              </Alert>
            </div>
          ) : null}
          <fieldset disabled={busy || locked} className="flex min-w-0 flex-col gap-4">
            <FieldRow id={`${id}-login`} label="Login" required>
              {(p) => <Input {...p} ref={loginRef} name="login" autoComplete="username" autoCapitalize="none" spellCheck={false} inputMode="text" maxLength={64} />}
            </FieldRow>
            <FieldRow id={`${id}-pw`} label="Parol" required>
              {(p) => (
                <Input
                  {...p}
                  ref={pwRef}
                  name="password"
                  type={showPw ? "text" : "password"}
                  autoComplete="current-password"
                  maxLength={128}
                  aria-invalid={problem?.kind === "invalid" || undefined}
                  end={
                    <button
                      type="button"
                      onClick={() => setShowPw((v) => !v)}
                      aria-pressed={showPw}
                      aria-label={showPw ? "Parolni yashirish" : "Parolni ko'rsatish"}
                      className="grid size-7 place-items-center rounded-sm text-muted hover:text-fg"
                    >
                      <Icon name="eye" size={16} />
                    </button>
                  }
                />
              )}
            </FieldRow>
            <Button type="submit" size="lg" fullWidth loading={busy}>
              Kirish
            </Button>
          </fieldset>
        </form>
      </div>
    </div>
  );
}
