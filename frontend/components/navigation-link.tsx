'use client';
import Link, { useLinkStatus } from 'next/link';
import type { ComponentProps } from 'react';

function Pending() {
  const { pending } = useLinkStatus();
  return pending ? <i role="status" aria-label="در حال باز کردن صفحه" className="navigation-pending" /> : null;
}

// Keep Next's normal link, keyboard and prefetch behavior. The indicator belongs
// to this transition only and disappears if navigation is interrupted.
export default function NavigationLink({ children, ...props }: ComponentProps<typeof Link>) {
  return (
    <Link {...props}>
      {children}
      <Pending />
    </Link>
  );
}
