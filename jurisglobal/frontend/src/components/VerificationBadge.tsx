// Shown on every legal result. It never defaults to "verified".
export type VerificationStatus = "verified" | "partial" | "unverified";

const STYLES: Record<
  VerificationStatus,
  { label: string; dot: string; text: string; ring: string }
> = {
  verified: {
    label: "Verified",
    dot: "bg-verified",
    text: "text-verified",
    ring: "border-verified/40",
  },
  partial: {
    label: "Partially verified",
    dot: "bg-partial",
    text: "text-partial",
    ring: "border-partial/40",
  },
  unverified: {
    label: "Unverified",
    dot: "bg-unverified",
    text: "text-unverified",
    ring: "border-unverified/40",
  },
};

export function VerificationBadge({ status }: { status: VerificationStatus }) {
  const s = STYLES[status];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border bg-white px-2.5 py-0.5 text-xs font-medium ${s.text} ${s.ring}`}
    >
      <span className={`h-2 w-2 rounded-full ${s.dot}`} aria-hidden />
      {s.label}
    </span>
  );
}