import { CustomerShell, groupClass, leadClass, titleClass } from "@/components/customer-shell";
import { signOutCustomer, withdrawMyMarketingConsent } from "@/lib/customer-actions";

const sectionTitle = "px-1 font-display text-xl font-semibold tracking-[-0.01em]";

/**
 * The suspended-card page body; the route loads the data. Gets only the marketing choice
 * (null = unknown), so it cannot show card, ledger or history. It never offers to grant consent.
 */
export function SuspendedView({ marketing, error }: { marketing: boolean | null; error: boolean }) {
  return (
    <CustomerShell>
      <div className="flex flex-col gap-3">
        <h1 className={titleClass}>Cardul tău este suspendat</h1>
        <p className={leadClass}>
          Momentan nu poți folosi ștampilele și recompensele. Vorbește cu personalul Cannoleria Titulescu la următoarea vizită.
        </p>
      </div>

      <section aria-labelledby="marketing-title" className="flex flex-col gap-3">
        <h2 id="marketing-title" className={sectionTitle}>
          Oferte și noutăți
        </h2>
        <div className={`${groupClass} flex flex-col gap-4 p-4`}>
          {error && (
            <p role="alert" className="rounded-xl bg-red-50 p-3 text-red-900">
              Nu am putut salva alegerea. Încearcă din nou.
            </p>
          )}
          {marketing === null ? (
            <p className="leading-relaxed">Nu putem afișa acum alegerea ta despre oferte și noutăți. Încearcă din nou mai târziu.</p>
          ) : marketing ? (
            <>
              <p className="leading-relaxed">
                Primești oferte și noutăți de la Cannoleria Titulescu.{" "}
                <span className="text-ink/70">Poți renunța oricând, și cât timp cardul este suspendat.</span>
              </p>
              <form action={withdrawMyMarketingConsent}>
                <button
                  type="submit"
                  className="inline-flex min-h-12 w-full items-center justify-center rounded-[14px] border border-ink/20 bg-surface px-4 font-medium transition-transform duration-150 ease-out active:scale-[0.98]"
                >
                  Nu mai vreau oferte și noutăți
                </button>
              </form>
            </>
          ) : (
            <p className="leading-relaxed">Nu primești oferte și noutăți de la Cannoleria Titulescu.</p>
          )}
        </div>
      </section>

      <form action={signOutCustomer} className="text-center">
        <button type="submit" className="min-h-11 rounded-full px-4 font-medium text-ink/75 hover:bg-ink/5">
          Ieși din cont
        </button>
      </form>
    </CustomerShell>
  );
}
