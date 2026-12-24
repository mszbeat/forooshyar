import { brand } from '@/lib/brand';

export function BrandLogo({
  size = 38,
  className,
}: {
  size?: number;
  className?: string;
}) {
  return (
    <img
      className={['sellora-brand-mark', className].filter(Boolean).join(' ')}
      src={brand.logo.markPng}
      width={size}
      height={size}
      alt=""
      aria-hidden="true"
    />
  );
}
