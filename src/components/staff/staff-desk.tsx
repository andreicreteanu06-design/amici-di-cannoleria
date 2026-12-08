"use client";

import { unstable_rethrow, useRouter } from "next/navigation";
import { useCallback, useId, useState, useTransition } from "react";
import { normalizeQrToken } from "@/lib/qr-token";
import { awardStamp, findCustomer, previewCard, redeemReward } from "@/lib/staff-actions";
import type { CardSummary, ProgramState, StaffResult, StaffReward } from "@/lib/staff-view";
import { programBlocker, staffMessage, withBalance } from "@/lib/staff-view";
import { AlertIcon, BackIcon, CheckIcon, GiftIcon, KeyboardIcon, PhoneIcon, ScanIcon } from "./icons";
import { stamps } from "@/lib/ro";
import { QrScanner } from "./qr-scanner";
import { StampCard } from "./stamp-card";

type Source = { kind: "qr"; token: string } | { kind: "phone"; phone: string };
type View =
  | { name: "start" }
  | { name: "scan" }
  | { name: "manual" }
  | { name: "phone" }
  | { name: "card"; summary: CardSummary; source: Source };
type Notice = { tone: "success" | "error"; text: string } | null;

/** Idempotency key for one intended operation; a retry reuses it, so the database acts once. */
function newKey(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16)); // randomUUID needs HTTPS; getRandomValues does not
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/**
 * A dropped connection or a server crash rejects the action call: report it like any failure,
 * with the same "press again" advice (the idempotency key makes that safe). Next.js redirects
 * (session expired) are rethrown so the navigation to /login still happens.
 */
async function safe<T>(call: Promise<StaffResult<T>>, lookup = false): Promise<StaffResult<T>> {
  try {
    return await call;
  } catch (error) {
    unstable_rethrow(error);
    const code = lookup ? "network_lookup" : "network";
    return { ok: false, code, message: staffMessage(code) };
  }
}

const primary =
  "inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-xl bg-accent px-5 text-lg font-semibold text-ink transition-[transform,background-color] duration-150 ease-out hover:bg-accent-hover active:scale-[0.98] disabled:cursor-not-allowed disabled:bg-ink/10 disabled:text-ink/50 disabled:active:scale-100";
const secondary =
  "inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-ink/20 bg-surface px-4 font-medium text-ink transition-[transform,background-color] duration-150 ease-out hover:bg-ink/5 active:scale-[0.98] disabled:opacity-50";
const quiet = "min-h-11 rounded-lg px-3 font-medium text-ink underline decoration-accent decoration-2 underline-offset-4 hover:bg-ink/5";
const field = "min-h-12 w-full rounded-xl border border-ink/25 bg-surface px-4 text-lg text-ink placeholder:text-ink/72";

export function StaffDesk({ program }: { program: ProgramState }) {
  const router = useRouter();
  const [view, setView] = useState<View>({ name: "start" });
  const [notice, setNotice] = useState<Notice>(null);
  const [pending, startTransition] = useTransition();
  const [awardKey, setAwardKey] = useState(newKey);
  const [receipt, setReceipt] = useState("");
  const [code, setCode] = useState("");
  const [phone, setPhone] = useState(""); // controlled: a failed lookup keeps what was typed
  const [justAwarded, setJustAwarded] = useState(0);
  const [confirming, setConfirming] = useState<{ reward: StaffReward; key: string } | null>(null);
  const ids = useId();

  const reset = (next: View = { name: "start" }) => {
    setView(next);
    setConfirming(null);
    setReceipt("");
    setJustAwarded(0);
    setAwardKey(newKey());
  };

  const openCard = (summary: CardSummary, source: Source) => {
    reset({ name: "card", summary, source });
    setNotice(null);
    setCode("");
    setPhone("");
  };

  const loadToken = useCallback(
    (token: string) =>
      startTransition(async () => {
        const result = await safe(previewCard(token), true);
        if (result.ok) openCard(result.data, { kind: "qr", token });
        else {
          setNotice({ tone: "error", text: result.message });
          setView({ name: "start" });
        }
      }),
    [], // eslint-disable-line react-hooks/exhaustive-deps -- setters are stable
  );

  const submitManual = (event: React.FormEvent) => {
    event.preventDefault();
    startTransition(async () => {
      const result = await safe(previewCard(code), true);
      if (result.ok) openCard(result.data, { kind: "qr", token: normalizeQrToken(code) ?? code });
      else setNotice({ tone: "error", text: result.message });
    });
  };

  const submitPhone = (event: React.FormEvent) => {
    event.preventDefault();
    startTransition(async () => {
      const result = await safe(findCustomer(phone), true);
      if (!result.ok) setNotice({ tone: "error", text: result.message });
      else if (!result.data) setNotice({ tone: "error", text: "Niciun client cu acest număr. Verifică numărul sau scanează cardul." });
      else openCard(result.data.summary, { kind: "phone", phone: result.data.phone });
    });
  };

  const giveStamp = (summary: CardSummary, source: Source) =>
    startTransition(async () => {
      const via = source.kind === "qr" ? { kind: "qr" as const, token: source.token } : { kind: "phone" as const, phone: source.phone };
      const result = await safe(awardStamp({ via, key: awardKey, receipt }, summary.program));
      if (!result.ok) {
        setNotice({ tone: "error", text: result.message }); // same key kept: pressing again cannot stamp twice
        return;
      }
      const { stampsAwarded, balance, duplicate } = result.data;
      if (!duplicate) navigator.vibrate?.(60);
      setView({ name: "card", source, summary: withBalance(summary, balance) });
      setJustAwarded(duplicate ? 0 : stampsAwarded);
      setNotice({
        tone: "success",
        text: duplicate
          ? `Ștampila era deja înregistrată; nu s-a adăugat încă una. Sold: ${stamps(balance)}.`
          : `${stampsAwarded > 1 ? `${stampsAwarded} ștampile acordate` : "Ștampilă acordată"}. Sold: ${stamps(balance)}.`,
      });
      setReceipt("");
      setAwardKey(newKey());
      router.refresh();
    });

  const giveReward = (summary: CardSummary, token: string) =>
    startTransition(async () => {
      if (!confirming) return;
      const result = await safe(redeemReward({ token, rewardId: confirming.reward.id, key: confirming.key }));
      if (!result.ok) {
        setNotice({ tone: "error", text: result.message });
        return;
      }
      setView({ name: "card", source: { kind: "qr", token }, summary: withBalance(summary, result.data.balance) });
      setJustAwarded(0);
      setNotice({
        tone: "success",
        text: `${result.data.duplicate ? "Recompensa era deja înregistrată" : "Recompensă dată"}: ${confirming.reward.name}. Cod ${result.data.reference}. Sold: ${stamps(result.data.balance)}.`,
      });
      setConfirming(null);
      router.refresh();
    });

  const banner = notice && (
    <p
      role={notice.tone === "error" ? "alert" : "status"}
      className={`flex items-start gap-2 rounded-xl p-4 ${notice.tone === "error" ? "bg-red-50 text-red-900" : "bg-accent/15 text-ink"}`}
    >
      {notice.tone === "error" ? <AlertIcon className="mt-0.5 shrink-0" /> : <CheckIcon className="mt-0.5 shrink-0" />}
      <span>{notice.text}</span>
    </p>
  );

  if (view.name === "card") {
    const { summary, source } = view;
    const blocker = programBlocker(summary.program);
    const needsReceipt = summary.program?.min_receipt_amount != null;
    return (
      <div className="flex flex-col gap-4 [@media(max-height:600px)]:gap-3">
        <button type="button" className="-ml-2 inline-flex min-h-11 items-center gap-1 self-start rounded-lg px-2 font-medium hover:bg-ink/5" onClick={() => (reset(), setNotice(null))}>
          <BackIcon width={20} height={20} /> Client nou
        </button>
        <StampCard summary={summary} justAwarded={justAwarded} viaPhone={source.kind === "phone"} />
        {banner}
        {source.kind === "phone" && !blocker && (
          <p className="text-sm text-ink/75">Ștampila dată fără QR apare marcată „Fără QR” în activitate.</p>
        )}

        {summary.rewards.length > 0 && (
          <section aria-labelledby={`${ids}-rewards`} className="flex flex-col gap-2">
            <h2 id={`${ids}-rewards`} className="font-display text-lg font-semibold tracking-[-0.01em]">
              Recompense
            </h2>
            {source.kind === "phone" && <p className="text-sm text-ink/75">Recompensele se dau doar după scanarea cardului clientului.</p>}
            <ul className="flex flex-col gap-2">
              {summary.rewards.map((reward) => (
                <li key={reward.id} className="ticket flex items-stretch overflow-hidden rounded-xl border border-ink/15">
                  <span
                    className={`grid w-14 shrink-0 place-items-center border-r border-dashed border-ink/30 text-lg font-bold tabular-nums ${
                      reward.available ? "bg-accent/20" : "bg-ink/5 text-ink/72"
                    }`}
                  >
                    {reward.required_stamps}
                  </span>
                  <div className="min-w-0 flex-1 py-3 pr-2 pl-3">
                    <p className="font-medium">{reward.name}</p>
                    <p className="text-sm text-ink/70">
                      {reward.available
                        ? `Costă ${stamps(reward.required_stamps)}`
                        : summary.balance < reward.required_stamps
                          ? `Mai trebuie ${stamps(reward.required_stamps - summary.balance)}`
                          : "Indisponibilă acum"}
                    </p>
                  </div>
                  {source.kind === "qr" && reward.available && (
                    <button
                      type="button"
                      className="mr-3 inline-flex min-h-11 shrink-0 items-center gap-1.5 self-center rounded-xl border border-ink/20 px-3 font-medium whitespace-nowrap hover:bg-ink/5 active:scale-[0.98] disabled:opacity-50"
                      disabled={pending}
                      onClick={() => setConfirming({ reward, key: newKey() })}
                    >
                      <GiftIcon width={18} height={18} /> Folosește
                    </button>
                  )}
                </li>
              ))}
            </ul>
            {confirming && source.kind === "qr" && (
              <div role="group" aria-label="Confirmare recompensă" className="flex flex-col gap-3 rounded-xl border-2 border-ink p-4">
                <p>
                  Dai <strong>{confirming.reward.name}</strong> clientului {summary.customer.label}? Se scad{" "}
                  {stamps(confirming.reward.required_stamps)}.
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" className={secondary} disabled={pending} onClick={() => setConfirming(null)}>
                    Renunță
                  </button>
                  <button type="button" className={primary} disabled={pending} onClick={() => giveReward(summary, source.token)}>
                    {pending ? "Se înregistrează…" : "Confirmă"}
                  </button>
                </div>
              </div>
            )}
          </section>
        )}

        <div className="sticky bottom-0 -mx-4 mt-2 flex flex-col gap-3 border-t border-ink/10 bg-surface/95 px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] backdrop-blur-sm sm:mx-0 sm:px-0">
          {blocker && (
            <p id={`${ids}-blocker`} className="rounded-xl bg-ink/5 p-3 text-sm">
              {blocker}
            </p>
          )}
          {needsReceipt && !blocker && (
            <label className="flex flex-col gap-1 font-medium">
              Suma de pe bon (lei)
              <input
                inputMode="decimal"
                autoComplete="off"
                value={receipt}
                onChange={(e) => setReceipt(e.target.value)}
                className={field}
                placeholder="de exemplu 25,50"
              />
            </label>
          )}
          {!confirming && (
            <button
              type="button"
              className={primary}
              disabled={pending || Boolean(blocker)}
              aria-describedby={blocker ? `${ids}-blocker` : undefined}
              onClick={() => giveStamp(summary, source)}
            >
              <CheckIcon /> {pending ? "Se înregistrează…" : "Acordă ștampila"}
            </button>
          )}
        </div>
      </div>
    );
  }

  const blocker = programBlocker(program);
  return (
    <div className="flex flex-col gap-4">
      {blocker ? (
        <p className="rounded-xl bg-ink/5 p-4">{blocker}</p>
      ) : (
        <p className="text-ink/75 [text-wrap:balance]">
          Program activ: <span className="font-medium text-ink">{program.name}</span>
          {program.stamp_threshold ? ` · ${stamps(program.stamp_threshold)}\u00a0pe\u00a0card` : null}
        </p>
      )}
      {banner}

      {view.name === "scan" ? (
        <>
          <QrScanner onToken={loadToken} />
          {pending && <p role="status">Se verifică cardul…</p>}
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className={secondary} onClick={() => setView({ name: "manual" })}>
              <KeyboardIcon /> Cod manual
            </button>
            <button type="button" className={secondary} onClick={() => setView({ name: "start" })}>
              Renunță
            </button>
          </div>
        </>
      ) : view.name === "manual" ? (
        <form onSubmit={submitManual} className="flex flex-col gap-3">
          <label className="flex flex-col gap-1 font-medium">
            Codul cardului
            <textarea
              name="code"
              required
              value={code}
              onChange={(e) => setCode(e.target.value)}
              rows={3}
              autoCapitalize="off"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              className={`${field} py-3 font-mono text-base`}
              placeholder="1a2b 3c4d …"
            />
          </label>
          <p className="text-sm text-ink/75">
            Clientul îl găsește pe card, la „Codul nu se scanează?”. Poți să-l tastezi sau să-l lipești; spațiile nu contează.
          </p>
          <button type="submit" className={primary} disabled={pending}>
            {pending ? "Se verifică…" : "Caută cardul"}
          </button>
          <button type="button" className={quiet} onClick={() => setView({ name: "start" })}>
            Înapoi
          </button>
        </form>
      ) : view.name === "phone" ? (
        <form onSubmit={submitPhone} className="flex flex-col gap-3">
          <label className="flex flex-col gap-1 font-medium">
            Telefonul clientului
            <input name="phone" type="tel" inputMode="tel" autoComplete="off" required value={phone} onChange={(e) => setPhone(e.target.value)} className={field} placeholder="0722 123 456" />
          </label>
          <button type="submit" className={primary} disabled={pending}>
            {pending ? "Se caută…" : "Caută clientul"}
          </button>
          <button type="button" className={quiet} onClick={() => setView({ name: "start" })}>
            Înapoi
          </button>
        </form>
      ) : (
        <>
          <button type="button" className={`${primary} min-h-20 text-xl`} onClick={() => (setNotice(null), setView({ name: "scan" }))}>
            <ScanIcon width={28} height={28} /> Scanează cardul
          </button>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className={secondary} onClick={() => (setNotice(null), setView({ name: "manual" }))}>
              <KeyboardIcon /> Cod manual
            </button>
            <button type="button" className={secondary} onClick={() => (setNotice(null), setView({ name: "phone" }))}>
              <PhoneIcon /> După telefon
            </button>
          </div>
        </>
      )}
    </div>
  );
}
