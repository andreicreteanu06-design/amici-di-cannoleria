import Image from "next/image";
import type { ReactNode } from "react";
import { LogoutIcon } from "@/components/staff/icons";
import type { Employee } from "@/lib/auth";
import { signOut } from "@/lib/auth-actions";
import { AdminRail, AdminTabs } from "./admin-nav";

/** Owner layout: a rail on desktop, header and section tabs on phones and tablets. */
export function AdminShell({ employee, children }: { employee?: Employee; children: ReactNode }) {
  const account = employee && (
    <div className="flex min-w-0 items-center gap-2">
      <p className="min-w-0 text-sm leading-tight [overflow-wrap:anywhere]">
        <span className="block font-semibold">{employee.displayName}</span>
        <span className="text-ink/72">Proprietar</span>
      </p>
      <form action={signOut}>
        <button type="submit" aria-label="Deconectare" className="grid size-11 place-items-center rounded-xl hover:bg-ink/5 active:scale-95">
          <LogoutIcon />
        </button>
      </form>
    </div>
  );

  return (
    <div className="flex flex-1 bg-surface text-ink">
      <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col justify-between border-r border-ink/10 px-4 py-6 lg:flex">
        <div className="flex flex-col gap-8">
          <Image src="/brand/logo-cannoleria.png" alt="Cannoleria" width={176} height={87} priority className="h-auto w-[150px]" />
          {employee && <AdminRail />}
        </div>
        {account}
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="border-b border-ink/10 px-4 lg:hidden">
          <div className="flex items-center justify-between gap-3 py-3">
            <Image src="/brand/logo-cannoleria.png" alt="Cannoleria" width={176} height={87} priority className="h-auto w-[128px] shrink-0" />
            {account}
          </div>
          {employee && <AdminTabs />}
        </header>
        <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-4 pt-6 pb-10 sm:px-6 lg:px-10 lg:pt-10">{children}</main>
      </div>
    </div>
  );
}
