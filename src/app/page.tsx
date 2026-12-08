import Link from "next/link";
import { buttonClass, CustomerShell, groupClass, leadClass, linkClass, titleClass } from "@/components/customer-shell";

const steps = [
  ["Te înscrii din telefon", "Doar numele și numărul de mobil, confirmat printr-un cod prin SMS."],
  ["Arăți codul la casă", "Personalul scanează codul de pe card și îți pune ștampila."],
  ["Vezi totul pe card", "Ștampilele strânse și recompensele stabilite de Cannoleria Titulescu."],
] as const;

/** Public landing page for customers. Staff sign in at /login (not linked here). */
export default function Home() {
  return (
    <CustomerShell>
      <div className="flex flex-col gap-3">
        <h1 className={titleClass}>Cardul tău de fidelitate de la Cannoleria Titulescu</h1>
        <p className={leadClass}>Strângi ștampile la fiecare vizită, iar la casă personalul îți vede numele.</p>
        <p className="inline-flex items-center gap-1.5 self-start rounded-full bg-ink/[0.06] px-3 py-1.5 text-sm font-medium">
          <svg viewBox="0 0 24 24" width={16} height={16} fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11Z" />
            <circle cx="12" cy="10" r="2.25" />
          </svg>
          Valabil doar la Cannoleria Titulescu
        </p>
      </div>

      <ol className={groupClass} aria-label="Cum funcționează">
        {steps.map(([title, text], i) => (
          <li key={title} className="flex gap-4 border-b border-ink/[0.08] px-4 py-4 last:border-b-0">
            <span className="grid size-9 shrink-0 place-items-center rounded-full bg-accent font-display font-bold text-ink" aria-hidden="true">
              {i + 1}
            </span>
            <span className="flex flex-col gap-0.5">
              <span className="font-semibold">{title}</span>
              <span className="text-ink/72">{text}</span>
            </span>
          </li>
        ))}
      </ol>

      <div className="flex flex-col items-center gap-4">
        <Link href="/inscriere" className={buttonClass}>
          Înscrie-te
        </Link>
        <p>
          Ai deja cardul?{" "}
          <Link href="/card/intrare" className={linkClass}>
            Intră în cont
          </Link>
        </p>
      </div>
    </CustomerShell>
  );
}
