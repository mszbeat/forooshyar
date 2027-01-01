import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import './fonts.css';
import './globals.css';
import { AuthProvider } from '@/lib/auth';
import { ToastProvider } from '@/components/ui';
import './landing.css';
import './studio.css';
import './workspace.css';
import './glass.css';
import './auth.css';
import './craft.css';
import './lively.css';
import './appearance.css';
import './interaction.css';
import './design.css';
import './surfaces.css';
import { defaultAppearance, firstPaint, variables } from '@/lib/appearance-palette';
import { SiteFrame } from '@/components/site-frame';
import { brand } from '@/lib/brand';

const social = {
  title: `${brand.name} — ${brand.tagline}`,
  description: brand.description,
  images: [brand.logo.markPng],
};

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || 'https://forooshyar-lac.vercel.app'),
  title: `${social.title} برای فروشگاه‌های آنلاین`,
  description: brand.description,
  applicationName: brand.name,
  keywords: [brand.name, brand.latin, 'دستیار فروش', 'فروشگاه اینستاگرام', 'پاسخ خودکار', 'پنل فروشنده'],
  openGraph: { ...social, type: 'website', locale: 'fa_IR', siteName: brand.name },
  twitter: { ...social, card: 'summary' },
  icons: {
    icon: { url: '/icon.svg?v=n2', type: 'image/svg+xml', sizes: 'any' },
    apple: brand.logo.markPng,
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: defaultAppearance.light.background },
    { media: '(prefers-color-scheme: dark)', color: defaultAppearance.dark.background },
  ],
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="fa"
      dir="rtl"
      style={variables(defaultAppearance)}
      data-preset="petrol"
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: firstPaint }} />
      </head>
      <body>
        <AuthProvider>
          <ToastProvider>
            <SiteFrame>{children}</SiteFrame>
          </ToastProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
