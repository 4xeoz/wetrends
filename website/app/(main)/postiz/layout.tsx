import Link from 'next/link';
import type { ReactNode } from 'react';

export default function PostizInformationLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen bg-[#F7F4F2] px-5 pb-24 pt-32 text-[#171114] sm:px-8">
      <article className="mx-auto max-w-3xl">
        <Link href="/postiz" className="text-xs font-bold uppercase tracking-[0.2em] text-[#C72C5B]">
          WeTrends Postiz
        </Link>
        <div className="mt-6 space-y-6 text-base leading-7 text-black/75 [&_a]:text-[#A71F4A] [&_a]:underline [&_h1]:text-4xl [&_h1]:font-bold [&_h1]:tracking-tight [&_h1]:text-[#171114] [&_h2]:pt-3 [&_h2]:text-xl [&_h2]:font-semibold [&_h2]:text-[#171114]">
          {children}
        </div>
        <nav aria-label="Postiz information" className="mt-12 flex flex-wrap gap-5 border-t border-black/10 pt-6 text-sm">
          <Link href="/postiz">Home</Link>
          <Link href="/postiz/privacy">Privacy notice</Link>
          <Link href="/postiz/terms">Terms of use</Link>
          <a href="mailto:team@wetrends.co.uk">Contact</a>
        </nav>
      </article>
    </div>
  );
}
