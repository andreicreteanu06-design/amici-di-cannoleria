import type { Metadata } from "next";
import Link from "next/link";
import { CustomerShell, leadClass, linkClass, titleClass } from "@/components/customer-shell";
import { PhoneFlow } from "@/components/phone-flow";

export const metadata: Metadata = { title: "Intră în cont · Amici di Cannoleria" };

export default function CustomerSignInPage() {
  return (
    <CustomerShell>
      <div className="flex flex-col gap-3">
        <h1 className={titleClass}>Bine ai revenit</h1>
        <p className={leadClass}>Intră cu numărul de mobil cu care te-ai înscris.</p>
      </div>
      <PhoneFlow mode="login" />
      <p className="text-center">
        Nu ai încă cardul?{" "}
        <Link href="/inscriere" className={linkClass}>
          Înscrie-te
        </Link>
      </p>
    </CustomerShell>
  );
}
