import { fmt } from "./ui";

const dayLabel = new Intl.DateTimeFormat("ro-RO", { day: "numeric", month: "short", timeZone: "UTC" });

/**
 * Daily bars for one series, drawn in SVG with no chart library. Bars are ink; a dashed line marks
 * the maximum, labelled with its value. A table follows for screen readers and exact values.
 */
export function BarChart({ title, unit, days }: { title: string; unit: string; days: { day: string; value: number }[] }) {
  const max = Math.max(1, ...days.map((d) => d.value));
  const total = days.reduce((s, d) => s + d.value, 0);
  const peak = days.reduce((a, d) => (d.value > a.value ? d : a), days[0] ?? { day: "", value: 0 });
  const uniquePeak = days.filter((d) => d.value === max).length === 1;
  const w = 100 / Math.max(days.length, 1);

  return (
    <figure className="flex flex-col gap-3">
      <figcaption className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="font-semibold">{title}</span>
        <span className="text-sm text-ink/72 tabular-nums">
          {fmt(total)} {unit} în interval{total > 0 && uniquePeak ? ` · cel mai mult pe ${dayLabel.format(new Date(peak.day))}` : ""}
        </span>
      </figcaption>
      {total === 0 ? (
        <p className="grid h-32 place-items-center rounded-xl bg-ink/[0.04] text-sm text-ink/72">Nicio înregistrare în acest interval.</p>
      ) : (
        <div aria-hidden="true" className="relative flex flex-col gap-1.5">
          <span className="absolute -top-1 right-0 bg-surface pl-1.5 text-xs text-ink/72 tabular-nums">{fmt(max)}</span>
          <svg viewBox="0 0 100 40" preserveAspectRatio="none" className="h-32 w-full overflow-visible">
            <line x1="0" y1="40" x2="100" y2="40" stroke="currentColor" strokeOpacity="0.15" strokeWidth="1" vectorEffect="non-scaling-stroke" />
            <line x1="0" y1="2" x2="100" y2="2" stroke="currentColor" strokeOpacity="0.12" strokeWidth="1" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
            {days.map((d, i) => {
              const h = (d.value / max) * 38;
              return (
                <rect
                  key={d.day}
                  x={i * w + w * 0.15}
                  y={40 - h}
                  width={w * 0.7}
                  height={h}
                  rx={Math.min(0.8, w * 0.2)}
                  className="fill-ink"
                />
              );
            })}
          </svg>
          <div className="flex justify-between text-xs text-ink/72 tabular-nums">
            <span>{days[0] && dayLabel.format(new Date(days[0].day))}</span>
            <span>{days.at(-1) && dayLabel.format(new Date(days.at(-1)!.day))}</span>
          </div>
        </div>
      )}
      <table className="sr-only">
        <caption>{title}</caption>
        <thead>
          <tr>
            <th scope="col">Zi</th>
            <th scope="col">{unit}</th>
          </tr>
        </thead>
        <tbody>
          {days.map((d) => (
            <tr key={d.day}>
              <td>{dayLabel.format(new Date(d.day))}</td>
              <td>{d.value}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
