export function BrandLogo({
  size = 38,
  className,
}: {
  size?: number;
  animated?: boolean;
  className?: string;
}) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden="true">
      <path
        d="M4 20C4 10 11 5 21 5h6c11 0 17 6 17 16v4c0 11-7 16-17 16H15l-9 5 1-12c-2-2-3-6-3-10Z"
        fill="var(--brand)"
      />
      <path d="M13 21c0-5 4-7 11-7s11 2 11 7v3c0 5-4 8-11 8s-11-3-11-8Z" fill="var(--on-brand)" />
      <path d="M20 21v4m8-4v4" stroke="var(--brand)" strokeWidth="3.6" strokeLinecap="round" />
    </svg>
  );
}
