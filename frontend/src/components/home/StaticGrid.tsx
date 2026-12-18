/** Flat SVG terrain: fallback for the 3D hero and a quiet echo behind the final CTA. */
const ROWS = 17;
const W = 1200;

function rowPath(i: number): string {
  const t = i / (ROWS - 1);
  const y = 120 + Math.pow(t, 1.5) * 620;
  const amp = 8 + t * 40;
  const pts: string[] = [];
  for (let x = 0; x <= W; x += 40) {
    const wy = y + Math.sin(x * 0.011 + i * 0.7) * amp * 0.6 + Math.cos(x * 0.006 - i) * amp * 0.4;
    pts.push(`${x === 0 ? "M" : "L"}${x} ${wy.toFixed(1)}`);
  }
  return pts.join(" ");
}

export function StaticGrid({ visible = true }: { visible?: boolean }) {
  return (
    <svg
      aria-hidden="true"
      viewBox={`0 0 ${W} 760`}
      preserveAspectRatio="xMidYMax slice"
      className={`absolute inset-0 h-full w-full transition-opacity duration-1000 ${visible ? "opacity-100" : "opacity-0"}`}
    >
      {Array.from({ length: ROWS }, (_, i) => (
        <path
          key={i}
          d={rowPath(i)}
          fill="none"
          stroke={i === 10 ? "#6C5CE7" : i % 2 ? "#7FA8F2" : "#B9B0F5"}
          strokeOpacity={i === 10 ? 0.8 : 0.2 + (i / ROWS) * 0.5}
          strokeWidth={1}
        />
      ))}
    </svg>
  );
}
