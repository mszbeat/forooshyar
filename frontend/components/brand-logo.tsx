import { brand } from '@/lib/brand';

export function BrandLogo({ size = 38, className }: { size?: number; className?: string }) {
  return <img
    className={['sellora-brand-mark', 'sellora-brand-mark--dark', className].filter(Boolean).join(' ')}
    src={brand.logo.dark}
    width={size}
    height={size}
    alt=""
    aria-hidden="true"
  />;
}
