import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'CashRun — compare token sales to reach a USDC target',
  description: 'Read-only comparison of single-token partial sales on Solana that would bring your total USDC to a target, with reasons and limits.',
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
