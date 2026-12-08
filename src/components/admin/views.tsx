import Link from "next/link";
import { ActivityList } from "@/components/staff/activity-list";
import { BackIcon } from "@/components/staff/icons";
import type { AdminRedemption, Analytics, CustomerDetail, CustomerEvent, CustomerRow, Overview } from "@/lib/admin-view";
import { CustomerAdmin } from "./customer-admin";
import type { Operation } from "@/lib/staff-view";
import { stamps } from "@/lib/ro";
import { BarChart } from "./bar-chart";
import { field, Figure, fmt, fmtDate, fmtDateTime, LifecycleCard, LoadError, PageHeader, Panel, primary, secondary } from "./ui";

/** Page bodies of the owner dashboard; the routes load the data and pass it in. */

const STATUS: Record<string, string> = { active: "Activ", blocked: "Blocat", anonymized: "Anonimizat" };
const CARD: Record<string, string> = { active: "Activ", blocked: "Blocat", replaced: "Înlocuit" };
const TYPE: Record<string, string> = {
  earn: "Ștampilă la vizită",
  signup_bonus: "Bonus de înscriere",
  redemption: "Recompensă",
  reversal: "Corecție",
  expiry: "Ștampile expirate",
};
export const CUSTOMER_STATUSES = Object.keys(STATUS);

export function CustomerListView(props: {
  q: string;
  status: string | null;
  page: number;
  pageSize: number;
  result: { total: number; rows: CustomerRow[] } | null;
}) {
  const { q, status, page, result } = props;
  const pages = result ? Math.max(1, Math.ceil(result.total / props.pageSize)) : 1;
  const link = (p: number) => `/admin/clienti?${new URLSearchParams({ ...(q && { q }), ...(status && { stare: status }), pagina: String(p) })}`;

  return (
    <>
      <PageHeader title="Clienți" lead="Caută după nume sau telefon. Soldul și istoricul vin din registrul de ștampile și nu se pot modifica de aici." />

      <form role="search" className="flex flex-col gap-2 sm:flex-row" action="/admin/clienti">
        <label className="sr-only" htmlFor="q">
          Caută client
        </label>
        <input id="q" name="q" type="search" defaultValue={q} placeholder="Nume sau telefon, de exemplu 0722…" maxLength={100} className={`${field} sm:flex-1`} />
        <label className="sr-only" htmlFor="stare">
          Stare
        </label>
        <select id="stare" name="stare" defaultValue={status ?? ""} className={`${field} sm:w-44`}>
          <option value="">Toate stările</option>
          {Object.entries(STATUS).map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
        <button type="submit" className={secondary}>
          Caută
        </button>
      </form>

      {!result ? (
        <LoadError what="lista de clienți" />
      ) : result.total === 0 ? (
        <p className="rounded-2xl bg-ink/[0.04] p-6 text-center text-ink/72">
          {q || status ? "Niciun client nu se potrivește căutării." : "Niciun client înscris încă. Clienții apar aici după ce se înscriu din telefon."}
        </p>
      ) : (
        <>
          <p className="text-sm text-ink/72 tabular-nums">
            {fmt(result.total)} {result.total === 1 ? "client" : "clienți"}
            {pages > 1 ? ` · pagina ${page} din ${pages}` : ""}
          </p>
          <ul className="divide-y divide-ink/[0.08] overflow-hidden rounded-2xl border border-ink/12">
            {result.rows.map((c) => (
              <li key={c.id}>
                <Link href={`/admin/clienti/${c.id}`} className="flex flex-col gap-1 px-4 py-3.5 hover:bg-ink/[0.03] sm:flex-row sm:items-center sm:gap-4">
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2 font-medium">
                      {c.full_name}
                      {c.status !== "active" && <span className="rounded-full bg-ink/10 px-2 py-0.5 text-xs font-medium">{STATUS[c.status]}</span>}
                    </span>
                    <span className="block text-sm text-ink/72 tabular-nums">{c.phone}</span>
                  </span>
                  <span className="flex gap-4 text-sm tabular-nums sm:w-80 sm:justify-end">
                    <span>{c.balance === null ? "Fără card activ" : stamps(c.balance)}</span>
                    <span className="text-ink/72">{c.last_visit_at ? `vizită ${fmtDate(c.last_visit_at)}` : `înscris ${fmtDate(c.created_at)}`}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          {pages > 1 && (
            <nav aria-label="Pagini" className="flex justify-between gap-2">
              {page > 1 ? (
                <Link href={link(page - 1)} className={secondary}>
                  Înapoi
                </Link>
              ) : (
                <span />
              )}
              {page < pages && (
                <Link href={link(page + 1)} className={secondary}>
                  Mai departe
                </Link>
              )}
            </nav>
          )}
        </>
      )}
    </>
  );
}

const EVENT: Record<string, string> = {
  "customer.blocked": "Blocat",
  "customer.unblocked": "Deblocat",
  "card.qr_rotated": "Cod QR schimbat",
};

export function CustomerDetailView({ detail: d, events }: { detail: CustomerDetail | null; events: CustomerEvent[] | null }) {
  const back = (
    <Link href="/admin/clienti" className="-ml-2 inline-flex min-h-11 items-center gap-1 self-start rounded-lg px-2 font-medium hover:bg-ink/5">
      <BackIcon width={20} height={20} /> Clienți
    </Link>
  );
  if (!d) {
    return (
      <>
        {back}
        <LoadError what="clientul (poate nu există)" />
      </>
    );
  }
  const { customer: c, card, marketing } = d;

  return (
    <>
      {back}
      <PageHeader title={c.full_name} lead={`Înscris pe ${fmtDate(c.created_at)} · cont ${STATUS[c.status].toLowerCase()}`} />
      <div className="grid gap-6 lg:grid-cols-[1fr_1.4fr]">
        <div className="flex flex-col gap-6">
          <section
            aria-label="Card"
            className="flex flex-col gap-4 rounded-[28px] bg-ink p-6 text-surface shadow-[0_24px_44px_-24px_rgb(45_45_45/0.7),0_2px_6px_rgb(45_45_45/0.18)]"
          >
            <div className="flex items-start justify-between gap-3 text-sm">
              <span className="font-display text-base font-semibold">Amici di Cannoleria</span>
              <span className="text-surface/72">{card ? `Card ${card.number}` : "Fără card"}</span>
            </div>
            {card ? (
              <>
                <p className="flex items-baseline gap-2.5">
                  <span className="font-display text-[3.5rem] leading-[0.85] font-bold tracking-[-0.04em] tabular-nums">{card.balance}</span>
                  <span className="text-surface/72">{stamps(card.balance).replace(/^\d+ /, "")} în sold</span>
                </p>
                <p className="text-sm text-surface/72">
                  Card {CARD[card.status]?.toLowerCase() ?? card.status} din {fmtDate(card.created_at)}. Soldul e suma registrului; o greșeală se corectează
                  anulând operația, nu schimbând soldul.
                </p>
              </>
            ) : (
              <p className="text-surface/85">Clientul nu are un card.</p>
            )}
          </section>
          <Panel title="Date de contact">
            <dl className="divide-y divide-ink/[0.08] overflow-hidden rounded-2xl bg-ink/[0.04]">
              {[
                ["Telefon", c.phone],
                ["Email", c.email ?? "—"],
                ["Oferte și noutăți", marketing ? `${marketing.status === "granted" ? "acceptat" : "retras"} pe ${fmtDate(marketing.at)}` : "nu a acceptat"],
              ].map(([k, v]) => (
                <div key={k} className="flex flex-col gap-0.5 px-4 py-3">
                  <dt className="text-sm text-ink/72">{k}</dt>
                  <dd className="font-medium tabular-nums [overflow-wrap:anywhere]">{v}</dd>
                </div>
              ))}
            </dl>
            <p className="text-sm text-ink/72">
              Acordul pentru marketing îl schimbă doar clientul, din profilul lui. Deschiderea acestei pagini se înregistrează în jurnalul de acces.
            </p>
          </Panel>
          <Panel title="Cont și cod">
            {c.status === "blocked" && <p className="rounded-xl bg-red-50 p-3 font-medium text-red-900">Client blocat: nu primește ștampile sau recompense.</p>}
            <CustomerAdmin customerId={c.id} status={c.status} hasCard={card?.status === "active"} />
            {events === null ? (
              <LoadError what="istoricul contului" />
            ) : events.length > 0 ? (
              <ul className="divide-y divide-ink/[0.08] overflow-hidden rounded-2xl bg-ink/[0.04]">
                {events.map((e, i) => (
                  <li key={`${e.at}-${i}`} className="flex flex-col gap-0.5 px-4 py-3">
                    <span className="font-medium">{EVENT[e.action] ?? e.action}</span>
                    <span className="text-sm text-ink/72 tabular-nums">
                      {fmtDateTime(e.at)} · {e.by}
                      {e.reason ? ` · ${e.reason}` : ""}
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
          </Panel>
        </div>

        <Panel title="Istoric" aside={<span className="text-sm text-ink/72">ultimele 100 de operații</span>}>
          {d.transactions.length === 0 ? (
            <p className="text-ink/72">Nicio operație pe card încă.</p>
          ) : (
            <ul className="divide-y divide-ink/[0.08] overflow-hidden rounded-2xl border border-ink/12">
              {d.transactions.map((t, i) => (
                <li key={`${t.at}-${i}`} className="flex items-center gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <p className={`font-medium ${t.reversed ? "line-through decoration-ink/40" : ""}`}>
                      {TYPE[t.type] ?? t.type}
                      {t.reward ? `: ${t.reward}` : ""}
                    </p>
                    <p className="text-sm text-ink/72 tabular-nums">
                      {fmtDateTime(t.at)}
                      {t.employee ? ` · ${t.employee}` : ""}
                      {t.reason ? ` · ${t.reason}` : ""}
                    </p>
                  </div>
                  {t.reversed && <span className="rounded-full bg-ink/10 px-2 py-0.5 text-xs font-medium">Anulată</span>}
                  <span className={`font-display text-lg font-semibold tabular-nums ${t.delta < 0 ? "text-ink/72" : ""}`}>
                    {t.delta > 0 ? `+${t.delta}` : `−${Math.abs(t.delta)}`}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </>
  );
}

export const ANALYTICS_PRESETS = [7, 30, 90] as const;
const fmtDay = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("ro-RO", { day: "numeric", month: "long", year: "numeric" });

export function AnalyticsView(props: { data: Analytics | null; preset: number | null; from: string; to: string; today: string }) {
  const { data, preset, from, to, today } = props;
  return (
    <>
      <PageHeader title="Analize" lead="Totul în ora României, pe zile calendaristice. Ștampilele și recompensele anulate nu se numără." />

      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <nav aria-label="Interval" className="flex flex-wrap gap-2">
          {ANALYTICS_PRESETS.map((p) => (
            <Link
              key={p}
              href={`/admin/analize?zile=${p}`}
              aria-current={preset === p ? "true" : undefined}
              className={
                preset === p
                  ? "inline-flex min-h-11 items-center justify-center rounded-xl bg-ink px-4 font-medium text-surface"
                  : secondary
              }
            >
              {p} zile
            </Link>
          ))}
        </nav>
        <form action="/admin/analize" className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1 text-sm font-medium">
            De la
            <input type="date" name="de_la" defaultValue={from} max={today} className={`${field} w-44`} />
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium">
            Până la
            <input type="date" name="pana_la" defaultValue={to} max={today} className={`${field} w-44`} />
          </label>
          <button type="submit" className={secondary}>
            Arată
          </button>
        </form>
      </div>

      {!data ? (
        <LoadError what="analizele (intervalul poate fi de cel mult un an, cu sfârșitul după început)" />
      ) : (
        <>
          <p className="text-sm text-ink/72">
            {fmtDay(data.from)} – {fmtDay(data.to)}
          </p>
          <section aria-label="Totaluri" className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2 xl:grid-cols-4">
            <Figure label="Înscrieri" value={fmt(data.totals.registrations)} definition="Conturi de client create în interval." />
            <Figure label="Clienți activi" value={fmt(data.totals.active_customers)} definition="Clienți cu cel puțin o ștampilă primită la casă, neanulată." />
            <Figure label="Ștampile" value={fmt(data.totals.stamps)} definition="Ștampile la vizite și bonus la înscriere, minus cele anulate." />
            <Figure label="Recompense date" value={fmt(data.totals.redemptions)} definition="Recompense acordate la casă, minus cele anulate." />
          </section>

          <div className="grid gap-6 xl:grid-cols-2">
            <Panel>
              <BarChart title="Ștampile pe zi" unit="ștampile" days={data.days.map((d) => ({ day: d.day, value: d.stamps }))} />
            </Panel>
            <Panel>
              <BarChart title="Înscrieri pe zi" unit="înscrieri" days={data.days.map((d) => ({ day: d.day, value: d.registrations }))} />
            </Panel>
            <Panel>
              <BarChart title="Recompense pe zi" unit="recompense" days={data.days.map((d) => ({ day: d.day, value: d.redemptions }))} />
            </Panel>
            <Panel title="Operații pe angajat">
              {data.employees.length === 0 ? (
                <p className="text-ink/72">Nicio ștampilă sau recompensă dată în acest interval.</p>
              ) : (
                <table className="w-full text-left tabular-nums">
                  <thead className="text-sm text-ink/72">
                    <tr>
                      <th scope="col" className="pb-2 font-medium">
                        Angajat
                      </th>
                      <th scope="col" className="pb-2 text-right font-medium">
                        Ștampile
                      </th>
                      <th scope="col" className="pb-2 text-right font-medium">
                        Recompense
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-ink/[0.08]">
                    {data.employees.map((e) => (
                      <tr key={e.name}>
                        <td className="py-2.5 font-medium">{e.name}</td>
                        <td className="py-2.5 text-right">{fmt(e.stamps)}</td>
                        <td className="py-2.5 text-right">{fmt(e.redemptions)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <p className="text-sm text-ink/72">Ștampile la vizite (fără bonusul de înscriere, care nu are angajat), minus cele anulate.</p>
            </Panel>
          </div>
          <p className="text-sm text-ink/72">
            Nu se calculează încă: valoarea vânzărilor (aplicația nu primește bonurile), rata de revenire pe cohorte și efectul ofertelor. Pentru ele e
            nevoie de date care nu există în aplicație.
          </p>
        </>
      )}
    </>
  );
}

export function OverviewView({ o, recent, last14, now }: { o: Overview | null; recent: Operation[] | null; last14: Analytics | null; now: Date }) {
  if (!o) return <LoadError what="prezentarea" />;
  const p = o.program;
  const nextAction =
    !p || (p.status === "draft" && !p.stamp_threshold) ? (
      <Link href="/admin/program" className={primary}>
        Scrie regulile
      </Link>
    ) : p.status === "draft" && p.active_rewards === 0 ? (
      <Link href="/admin/recompense" className={primary}>
        Adaugă o recompensă
      </Link>
    ) : p.status === "draft" ? (
      <Link href="/admin/program#aprobare" className={primary}>
        Verifică și aprobă
      </Link>
    ) : (
      <Link href="/admin/program" className={`${secondary} border-surface/30 bg-transparent text-surface hover:bg-surface/10`}>
        Vezi regulile
      </Link>
    );

  return (
    <>
      <PageHeader title="Prezentare" lead="Starea programului și activitatea de la Cannoleria Titulescu, din datele reale ale aplicației." />
      <LifecycleCard program={p} action={nextAction} />

      <section aria-label="Cifre" className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2 xl:grid-cols-4">
        <Figure
          label="Clienți înscriși · total"
          value={fmt(o.customers_total)}
          detail={`+${fmt(o.customers_new_30d)} în ultimele 30 de zile`}
          definition="Conturi de client active (fără cele blocate sau anonimizate)."
        />
        <Figure
          label="Clienți activi · 30 de zile"
          value={fmt(o.customers_active_30d)}
          definition="Clienți cu cel puțin o ștampilă primită la casă, neanulată."
        />
        <Figure
          label="Ștampile · 30 de zile"
          value={fmt(o.stamps_30d)}
          detail={`${fmt(o.stamps_total)} de la început`}
          definition="Ștampile la vizite și bonus la înscriere, minus cele anulate."
        />
        <Figure
          label="Recompense date · 30 de zile"
          value={fmt(o.redemptions_30d)}
          detail={`${fmt(o.redemptions_total)} de la început`}
          definition="Recompense acordate la casă, minus cele anulate."
        />
      </section>
      {!o.first_activity_at && (
        <p className="text-sm text-ink/72">
          Încă nu există activitate pe carduri. Cifrele apar după ce programul pornește și personalul dă primele ștampile.
        </p>
      )}

      <div className="grid gap-6 xl:grid-cols-[1.1fr_1fr]">
        <Panel
          title="Ultimele 14 zile"
          aside={
            <Link href="/admin/analize" className="inline-flex min-h-11 items-center text-sm font-medium underline decoration-accent decoration-2 underline-offset-4">
              Toate analizele
            </Link>
          }
        >
          {last14 ? <BarChart title="Ștampile pe zi" unit="ștampile" days={last14.days.map((d) => ({ day: d.day, value: d.stamps }))} /> : <LoadError what="graficul" />}
        </Panel>
        <Panel title="Activitate recentă" aside={o.first_activity_at ? <span className="text-sm text-ink/72">din {fmtDate(o.first_activity_at)}</span> : null}>
          <ActivityList operations={recent} now={now} />
        </Panel>
      </div>
    </>
  );
}

export function RedemptionLog({ items }: { items: AdminRedemption[] | null }) {
  return (
    <Panel title="Istoricul recompenselor" aside={<span className="text-sm text-ink/72">ultimele 50</span>}>
      {items === null ? (
        <LoadError what="istoricul recompenselor" />
      ) : items.length === 0 ? (
        <p className="text-ink/72">Nicio recompensă acordată încă. Aici apar, cu data, clientul, angajatul și costul de atunci.</p>
      ) : (
        <ul className="divide-y divide-ink/[0.08] overflow-hidden rounded-2xl border border-ink/12">
          {items.map((r) => (
            <li key={r.reference} className="flex items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className={`font-medium ${r.reversed ? "line-through decoration-ink/40" : ""}`}>{r.reward}</p>
                <p className="text-sm text-ink/72 tabular-nums">
                  {fmtDateTime(r.at)} · {r.customer} · dată de {r.employee} · cod {r.reference}
                </p>
              </div>
              {r.reversed && <span className="rounded-full bg-ink/10 px-2 py-0.5 text-xs font-medium">Anulată</span>}
              <span className="shrink-0 font-display text-lg font-semibold tabular-nums">−{r.cost}</span>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
