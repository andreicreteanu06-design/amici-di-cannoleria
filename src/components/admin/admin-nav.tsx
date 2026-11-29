"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { BadgeIcon, ChartIcon, CounterIcon, GiftIcon, HomeIcon, StampIcon, UsersIcon } from "@/components/staff/icons";

export const SECTIONS = [
  { href: "/admin", label: "Prezentare", icon: HomeIcon },
  { href: "/admin/program", label: "Program", icon: StampIcon },
  { href: "/admin/recompense", label: "Recompense", icon: GiftIcon },
  { href: "/admin/clienti", label: "Clienți", icon: UsersIcon },
  { href: "/admin/angajati", label: "Angajați", icon: BadgeIcon },
  { href: "/admin/analize", label: "Analize", icon: ChartIcon },
] as const;

const isCurrent = (path: string, href: string) => (href === "/admin" ? path === "/admin" : path.startsWith(href));

/** Desktop rail: icon + label, the current section in ink with an orange marker. */
export function AdminRail() {
  const path = usePathname();
  return (
    <nav aria-label="Secțiuni" className="flex flex-col gap-1">
      {SECTIONS.map(({ href, label, icon: Icon }) => {
        const on = isCurrent(path, href);
        return (
          <Link
            key={href}
            href={href}
            aria-current={on ? "page" : undefined}
            className={`flex min-h-11 items-center gap-3 rounded-xl px-3 font-medium transition-colors duration-150 ${
              on ? "bg-ink/[0.06] text-ink" : "text-ink/72 hover:bg-ink/[0.04] hover:text-ink"
            }`}
          >
            <Icon width={20} height={20} />
            <span className={on ? "underline decoration-accent decoration-[3px] underline-offset-[7px]" : ""}>{label}</span>
          </Link>
        );
      })}
      <span aria-hidden="true" className="my-2 h-px bg-ink/10" />
      <Link href="/staff" className="flex min-h-11 items-center gap-3 rounded-xl px-3 font-medium text-ink/72 hover:bg-ink/[0.04] hover:text-ink">
        <CounterIcon width={20} height={20} />
        Ghișeu
      </Link>
    </nav>
  );
}

/** Phone and tablet: the staff tab row, scrollable. */
export function AdminTabs() {
  const path = usePathname();
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    list.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [path]);
  return (
    <nav
      aria-label="Secțiuni"
      className="-mx-4 overflow-x-auto px-4 [scrollbar-width:none] [mask-image:linear-gradient(to_right,#000_85%,transparent)]"
    >
      <ul ref={list} className="flex w-max gap-5 pr-8 text-sm font-medium">
        {SECTIONS.map(({ href, label }) => {
          const on = isCurrent(path, href);
          return (
            <li key={href}>
              <Link
                href={href}
                aria-current={on ? "page" : undefined}
                className={`inline-flex min-h-11 items-center border-b-[3px] whitespace-nowrap ${on ? "border-accent text-ink" : "border-transparent text-ink/72 hover:text-ink"}`}
              >
                {label}
              </Link>
            </li>
          );
        })}
        <li>
          <Link href="/staff" className="inline-flex min-h-11 items-center border-b-[3px] border-transparent whitespace-nowrap text-ink/72 hover:text-ink">
            Ghișeu
          </Link>
        </li>
      </ul>
    </nav>
  );
}
