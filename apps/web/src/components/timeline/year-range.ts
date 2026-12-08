const dayMs = 86_400_000;

// Dates are inclusive in the plan. The right edge of the scale is January 1 of the following year.
export function yearRangeStyle(year: number, from: string, to: string) {
  const start = Date.UTC(year, 0, 1);
  const end = Date.UTC(year + 1, 0, 1);
  const first = Math.max(start, Math.floor(Date.parse(from) / dayMs) * dayMs);
  const afterLast = Math.min(end, (Math.floor(Date.parse(to) / dayMs) + 1) * dayMs);
  if (!(first < afterLast)) return { display: 'none', left: '0%', width: '0%' };
  return {
    left: `${100 * (first - start) / (end - start)}%`,
    width: `${100 * (afterLast - first) / (end - start)}%`,
  };
}
