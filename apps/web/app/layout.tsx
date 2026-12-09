import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import './globals.css';

export const metadata: Metadata = {
  title: 'Lumo',
  robots: { index: false, follow: false, nocache: true },
  referrer: 'no-referrer',
};
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  colorScheme: 'light dark',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#ffffff' },
    { media: '(prefers-color-scheme: dark)', color: '#041623' },
  ],
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        {/* The logo, light or dark to match the viewer. The name is read once: the page's own heading follows. */}
        <header className="brand">
          <picture>
            <source media="(prefers-color-scheme: dark)" srcSet="/lumo-lockup-on-dark.svg" />
            <img src="/lumo-lockup.svg" alt="Lumo" width="102" height="40" />
          </picture>
        </header>
        <main>{children}</main>
      </body>
    </html>
  );
}
