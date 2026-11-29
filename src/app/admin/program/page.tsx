import type { Metadata } from "next";
import { Suspense } from "react";
import { ProgramForm, ProgramStatusPanel } from "@/components/admin/program-editor";
import { AdminLoading, LifecycleCard, LoadError, PageHeader, Panel } from "@/components/admin/ui";
import { getProgram } from "@/lib/admin";
import { requireEmployee } from "@/lib/auth";

export const metadata: Metadata = { title: "Program · Panou proprietar" };

export default function ProgramPage() {
  return (
    <Suspense fallback={<AdminLoading card />}>
      <Program />
    </Suspense>
  );
}

async function Program() {
  await requireEmployee(["admin"]);
  const program = await getProgram();
  if (program === undefined) return <LoadError what="programul" />;
  return (
    <>
      <PageHeader
        title="Programul de fidelitate"
        lead="Regulile comerciale le stabilești tu. Programul rămâne ciornă și nu dă ștampile până nu îl aprobi explicit."
      />
      <LifecycleCard program={program} />
      <div className="grid gap-6 xl:grid-cols-[1.4fr_1fr]">
        <Panel title="Reguli">
          <ProgramForm program={program} />
        </Panel>
        <div id="aprobare" className="scroll-mt-6">
          <Panel title="Aprobare și stare">
            <ProgramStatusPanel program={program} />
          </Panel>
        </div>
      </div>
    </>
  );
}
