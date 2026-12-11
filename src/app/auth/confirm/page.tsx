import type { Metadata } from "next";
import { AuthFrame } from "@/app/login/auth-frame";
import { ConfirmRecoveryForm } from "./confirm-form";

export const metadata: Metadata = { title: "Parolă nouă · Amici di Cannoleria", referrer: "no-referrer" };

/**
 * Where the recovery email's link opens (/auth/confirm#token_hash=…&type=recovery). Opening it verifies
 * nothing, so a mail scanner that fetches the link uses nothing up: the token is checked only when the
 * user presses Continue (lib/password-actions.ts → confirmRecovery). The page itself holds no token.
 */
export default function ConfirmRecoveryPage() {
  return (
    <AuthFrame title="Parolă nouă" lead="Apasă „Continuă” ca să alegi parola nouă pentru contul tău.">
      <ConfirmRecoveryForm />
    </AuthFrame>
  );
}
