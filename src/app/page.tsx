import Image from "next/image";
import Link from "next/link";

const sections = [
  { href: "/inscriere", label: "Înscrie-te în program" },
  { href: "/card", label: "Cardul meu de fidelitate" },
  { href: "/staff", label: "Panou personal" },
  { href: "/admin", label: "Panou proprietar" },
];

export default function Home() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-8 bg-surface p-8 text-ink">
      <Image src="/brand/logo-cannoleria.png" alt="Cannoleria – La tradizione continua" width={236} height={116} priority />
      <h1 className="text-3xl font-semibold">Amici di Cannoleria</h1>
      <nav aria-label="Secțiuni">
        <ul className="flex flex-col gap-3 text-center">
          {sections.map((s) => (
            <li key={s.href}>
              <Link href={s.href} className="underline decoration-accent decoration-2 underline-offset-4">
                {s.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </main>
  );
}
