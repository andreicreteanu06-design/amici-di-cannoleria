import type { Metadata } from "next";
import { Suspense } from "react";
import { requireRecoverySession } from "@/lib/auth";
import { AuthFrame } from "../auth-frame";
import { NewPasswordForm } from "../password-forms";

export const metadata: Metadata = { title: "Alege parola nouă · Amici di Cannoleria" };

/** Reached from the recovery link (app/auth/confirm). Without that session the form is not shown. */
export default function NewPasswordPage() {
  return (
    <AuthFrame title="Alege parola nouă">
      <Suspense fallback={null}>
        <GuardedForm />
      </Suspense>
    </AuthFrame>
  );
}

async function GuardedForm() {
  await requireRecoverySession();
  return <NewPasswordForm />;
}
