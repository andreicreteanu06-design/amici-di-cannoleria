import Image from "next/image";
import type { ReactNode } from "react";
import { leadClass, titleClass } from "@/components/customer-shell";

/** Shared frame of the staff sign-in and password pages, in the customer pages' type and spacing. */
export function AuthFrame({ title, lead, children }: { title: string; lead?: string; children: ReactNode }) {
  return (
    <main className="flex flex-1 flex-col items-center justify-center bg-surface px-5 py-10 text-ink">
      <div className="flex w-full max-w-sm flex-col gap-6">
        <Image src="/brand/logo-cannoleria.png" alt="Cannoleria – La tradizione continua" width={176} height={87} priority className="h-auto w-[152px] self-center" />
        <div className="flex flex-col gap-2">
          <h1 className={titleClass}>{title}</h1>
          {lead && <p className={leadClass}>{lead}</p>}
        </div>
        {children}
      </div>
    </main>
  );
}
