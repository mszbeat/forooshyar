import { brand } from '@/lib/brand';

export function BrandLogo({
  size = 38,
  className,
}: {
  size?: number;
  className?: string;
}) {
  return (
    <>
      {(['dark', 'light'] as const).map((theme) => (
        <img
          key={theme}
          className={['sellora-brand-mark', `sellora-brand-mark--${theme}`, className].filter(Boolean).join(' ')}
          src={brand.logo[theme]}
          width={size}
          height={size}
          alt=""
          aria-hidden="true"
        />
      ))}
    </>
  );
}
