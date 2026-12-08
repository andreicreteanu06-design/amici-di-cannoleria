import type { Metadata } from "next";
import Link from "next/link";
import { linkClass } from "@/components/customer-shell";
import { AuthFrame } from "../auth-frame";
import { ResetRequestForm } from "../password-forms";

export const metadata: Metadata = { title: "Parolă nouă · Amici di Cannoleria" };

export default function ResetPage() {
  return (
    <AuthFrame title="Ai uitat parola?" lead="Scrie emailul contului de angajat. Îți trimitem un link cu care alegi o parolă nouă.">
      <ResetRequestForm />
      <Link href="/login" className={`${linkClass} inline-flex min-h-11 items-center self-center`}>
        Înapoi la autentificare
      </Link>
    </AuthFrame>
  );
}
