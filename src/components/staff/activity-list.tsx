import type { Operation } from "@/lib/staff-view";
import { signedDelta, stamps } from "@/lib/ro";

const TZ = "Europe/Bucharest";
const time = new Intl.DateTimeFormat("ro-RO", { hour: "2-digit", minute: "2-digit", timeZone: TZ });
const day = new Intl.DateTimeFormat("ro-RO", { day: "numeric", month: "long", timeZone: TZ });
const dayKey = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: TZ });

function dayLabel(date: Date, now: Date) {
  const key = dayKey(date);
  if (key === dayKey(now)) return "Azi";
  if (key === dayKey(new Date(now.getTime() - 86_400_000))) return "Ieri";
  return day.format(date);
}

function describe(op: Operation) {
  if (op.type === "earn") return `+${stamps(op.delta)}`;
  if (op.type === "redemption") return `Recompensă: ${op.reward ?? "—"}`;
  return op.delta === 0 ? "Corecție fără efect asupra soldului" : `Corecție ${signedDelta(op.delta)}`;
}

/** The location's latest operations, grouped by day ("now" from the request). operations = null: could not be loaded. */
export function ActivityList({ operations, now }: { operations: Operation[] | null; now: Date }) {
  if (operations === null) {
    return (
      <p role="alert" className="rounded-xl bg-red-50 p-4 text-red-900">
        Activitatea nu s-a putut încărca. Reîncarcă pagina; operațiile tale sunt salvate.
      </p>
    );
  }
  if (operations.length === 0) return <p className="text-ink/70">Nicio operație încă. Prima ștampilă dată va apărea aici.</p>;

  const groups = new Map<string, Operation[]>();
  for (const op of operations) {
    const label = dayLabel(new Date(op.at), now);
    groups.set(label, [...(groups.get(label) ?? []), op]);
  }

  return (
    <div className="flex flex-col gap-5">
      {[...groups].map(([label, ops]) => (
        <section key={label} aria-label={label}>
          <h3 className="mb-2 text-sm font-semibold text-ink/70">{label}</h3>
          <ul className="divide-y divide-ink/10 rounded-2xl border border-ink/15">
            {ops.map((op, i) => (
              <li key={`${op.at}-${i}`} className="flex items-center gap-3 px-4 py-3">
                <time dateTime={op.at} className="w-12 shrink-0 text-ink/70 tabular-nums">
                  {time.format(new Date(op.at))}
                </time>
                <div className="min-w-0 flex-1">
                  <p className={`font-medium ${op.reversed ? "line-through decoration-ink/40" : ""}`}>
                    {op.customer} · {describe(op)}
                  </p>
                  <p className="truncate text-sm text-ink/70">{op.employee ?? "—"}</p>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  {op.reversed && <span className="rounded-full bg-ink/10 px-2 py-0.5 text-xs font-medium">Anulată</span>}
                  {op.without_qr && <span className="rounded-full bg-ink px-2 py-0.5 text-xs font-medium text-surface">Fără QR</span>}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
