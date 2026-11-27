import Image from "next/image";
import Link from "next/link";

/** Temporary shell for sections whose functionality arrives in a later phase. */
export function SectionPlaceholder({ title, phase }: { title: string; phase: string }) {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-6 bg-surface p-8 text-center text-ink">
      <Image src="/brand/logo-cannoleria.png" alt="Cannoleria – La tradizione continua" width={236} height={116} priority />
      <h1 className="text-2xl font-semibold">{title}</h1>
      <p className="opacity-80">În construcție · {phase}</p>
      <Link href="/" className="underline decoration-accent decoration-2 underline-offset-4">
        Înapoi
      </Link>
    </main>
  );
}
