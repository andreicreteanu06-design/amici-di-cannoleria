import Link from "next/link";
import { buttonClass, CustomerShell, leadClass, titleClass } from "@/components/customer-shell";

/** The welcome screen after registration; the route checks the session and loads the name. */
export function WelcomeView({ fullName, emailSaved }: { fullName: string; emailSaved: boolean }) {
  const firstName = fullName.split(" ")[0];
  return (
    <CustomerShell>
      <div role="status" className="flex flex-col gap-3">
        <h1 className={titleClass}>Bine ai venit printre Amici, {firstName}.</h1>
        <p className={leadClass}>Cardul tău e gata. La următoarea vizită la Cannoleria Titulescu, arată codul de pe card la casă.</p>
      </div>

      <div aria-hidden="true" className="welcome-card flex aspect-[1.586] flex-col justify-between rounded-[28px] bg-ink p-6 text-surface shadow-[0_24px_44px_-24px_rgb(45_45_45/0.7),0_2px_6px_rgb(45_45_45/0.18)]">
        <div className="flex items-start justify-between gap-3 text-sm">
          <span className="font-display text-base font-semibold whitespace-nowrap tracking-[-0.01em]">Amici di Cannoleria</span>
          <span className="text-right leading-tight text-surface/72">Cannoleria Titulescu</span>
        </div>
        <div>
          <p className="text-sm text-surface/72">Membru</p>
          <p className="font-display text-[1.75rem] leading-tight font-semibold tracking-[-0.02em]">{fullName}</p>
        </div>
      </div>

      {!emailSaved && <p className="text-sm text-ink/70">Adresa de email nu a fost salvată. Cardul funcționează și fără ea.</p>}
      <Link href="/card" className={buttonClass}>
        Deschide cardul
      </Link>
    </CustomerShell>
  );
}
