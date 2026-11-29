import type { Metadata } from "next";
import { Suspense } from "react";
import { CustomerLoading } from "@/components/customer-shell";
import { ProfileView } from "@/components/customer-profile";
import { getConsents } from "@/lib/customer";

export const metadata: Metadata = { title: "Profil și confidențialitate · Amici di Cannoleria" };

export default function ProfilePage({ searchParams }: PageProps<"/card/profil">) {
  return (
    <Suspense fallback={<CustomerLoading />}>
      <Profile searchParams={searchParams} />
    </Suspense>
  );
}

async function Profile({ searchParams }: { searchParams: PageProps<"/card/profil">["searchParams"] }) {
  const [{ customer, consents }, { eroare }] = await Promise.all([getConsents(), searchParams]);
  return <ProfileView customer={customer} consents={consents} error={Boolean(eroare)} />;
}
