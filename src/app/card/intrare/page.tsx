import type { Metadata } from "next";
import Link from "next/link";
import { CustomerShell, linkClass } from "@/components/customer-shell";
import { PhoneFlow } from "@/components/phone-flow";

export const metadata: Metadata = { title: "Intră în cont · Amici di Cannoleria" };

export default function CustomerSignInPage() {
  return (
    <CustomerShell>
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold">Intră în cardul tău</h1>
        <p className="opacity-80">Folosește numărul de mobil cu care te-ai înscris.</p>
      </div>
      <PhoneFlow mode="login" />
      <p className="text-center text-sm">
        Nu ai card încă?{" "}
        <Link href="/inscriere" className={linkClass}>
          Înscrie-te
        </Link>
      </p>
    </CustomerShell>
  );
}
