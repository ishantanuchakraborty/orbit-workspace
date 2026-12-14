// The margin-protection flag: planned slots vs the cycle quota snapshot.
export default function QuotaBadge({ planned, quota }: { planned: number; quota: number }) {
  if (!quota) return null;
  const over = planned > quota;
  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold ${
        over ? "bg-red-100 text-red-700" : "bg-neutral-100 text-neutral-600"
      }`}
    >
      {planned}/{quota}
      {over && " — OVER QUOTA"}
    </span>
  );
}
