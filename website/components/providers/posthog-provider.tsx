"use client";

import Script from "next/script";
import Link from "next/link";
import { createContext, Suspense, useContext, useEffect, useState, type ReactNode } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { capturePageview, initPostHog } from "@/lib/analytics/posthog";

/**
 * Routes that are us, not visitors. The admin dashboard and the sign-in page
 * are only ever hit by the people who run the site, so counting them inflates
 * pageviews and pollutes every funnel with internal traffic.
 */
const INTERNAL_ROUTES = ['/me', '/sign-in'];

const CONSENT_KEY = "wetrends_analytics_consent";
type AnalyticsConsent = "granted" | "denied" | null;
const AnalyticsNoticeContext = createContext<ReactNode>(null);

export function HomepageAnalyticsNotice() {
  return useContext(AnalyticsNoticeContext);
}

function clearAnalyticsIdentifiers() {
  if (typeof window === "undefined") return;

  const isAnalyticsKey = (value: string) => /^(?:_ga|_gid|_gat|ph_|posthog)/i.test(value);
  for (const storage of [window.localStorage, window.sessionStorage]) {
    for (let index = storage.length - 1; index >= 0; index -= 1) {
      const key = storage.key(index);
      if (key && key !== CONSENT_KEY && isAnalyticsKey(key)) storage.removeItem(key);
    }
  }

  const cookieNames = document.cookie
    .split(";")
    .map((entry) => entry.split("=")[0]?.trim())
    .filter((name): name is string => Boolean(name && isAnalyticsKey(name)));
  for (const name of cookieNames) {
    document.cookie = `${name}=; Max-Age=0; Path=/; SameSite=Lax`;
    if (window.location.hostname === "wetrends.co.uk" || window.location.hostname.endsWith(".wetrends.co.uk")) {
      document.cookie = `${name}=; Max-Age=0; Path=/; Domain=.wetrends.co.uk; SameSite=Lax`;
    }
  }
}

function PageviewTracker({ enabled }: { enabled: boolean }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();

  useEffect(() => {
    if (!enabled || !pathname) return;
    if (INTERNAL_ROUTES.some((route) => pathname.startsWith(route))) return;

    const query = searchParams.toString();
    const url = query ? `${window.origin}${pathname}?${query}` : `${window.origin}${pathname}`;
    capturePageview(url);
    // Re-fire on every route change — App Router doesn't trigger the SDK's
    // own pageview capture since there's no full page load.
  }, [enabled, pathname, searchParams]);

  return null;
}

export function PostHogProvider({ children, inlineHomepageNotice }: { children: ReactNode; inlineHomepageNotice: boolean }) {
  const pathname = usePathname();
  const showInlineNotice = inlineHomepageNotice && pathname === '/';
  const privateClientPage = pathname?.startsWith('/recover/') || pathname?.startsWith('/pay/') || pathname?.startsWith('/book/');
  const [consent, setConsent] = useState<AnalyticsConsent>(null);
  const [ready, setReady] = useState(false);
  const gaId = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID;

  useEffect(() => {
    const saved = window.localStorage.getItem(CONSENT_KEY);
    setConsent(saved === "granted" || saved === "denied" ? saved : null);
    setReady(true);
  }, []);

  useEffect(() => {
    if (consent !== "granted" || privateClientPage) return;
    initPostHog();

    if (gaId) {
      window.dataLayer = window.dataLayer || [];
      window.gtag = (...args: unknown[]) => window.dataLayer?.push(args);
      window.gtag("js", new Date());
      window.gtag("config", gaId, {
        anonymize_ip: true,
        send_page_view: false,
      });
    }

    capturePageview(window.location.href);
  }, [consent, gaId, privateClientPage]);

  const choose = (next: Exclude<AnalyticsConsent, null>) => {
    if (next === "denied") clearAnalyticsIdentifiers();
    window.localStorage.setItem(CONSENT_KEY, next);
    setConsent(next);
  };

  const notice = ready && consent === null && !privateClientPage ? (
    <aside
      aria-label="Analytics preference"
      className={showInlineNotice
        ? "mx-auto w-full max-w-2xl rounded-2xl border border-white/15 bg-[#0F0F0F] p-5 text-left text-white shadow-2xl focus-within:[&_button:focus-visible]:outline-white sm:flex sm:items-center sm:justify-between sm:gap-6"
        : "fixed inset-x-4 bottom-4 z-[100] mx-auto max-w-2xl rounded-2xl border border-white/20 bg-[#0F0F0F] p-5 text-white shadow-2xl sm:flex sm:items-center sm:justify-between sm:gap-6"}
    >
      <p className="text-sm leading-relaxed text-white/75">
        We use optional analytics to understand which work brings useful enquiries. Nothing loads until you choose.{' '}
        <Link className="font-semibold text-white underline underline-offset-4" href="/privacy/">Privacy &amp; cookies</Link>
      </p>
      <div className="mt-4 flex shrink-0 gap-2 sm:mt-0">
        <button
          type="button"
          onClick={() => choose("denied")}
          className="rounded-full border border-white/20 px-4 py-2 text-sm font-semibold text-white hover:bg-white/10"
        >
          Decline
        </button>
        <button
          type="button"
          onClick={() => choose("granted")}
          className="rounded-full bg-[#C72C5B] px-4 py-2 text-sm font-semibold text-white hover:bg-[#A3244A]"
        >
          Allow analytics
        </button>
      </div>
    </aside>
  ) : null;

  return (
    <>
      {consent === "granted" && gaId && !privateClientPage && (
        <Script
          id="wetrends-ga4"
          src={`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(gaId)}`}
          strategy="afterInteractive"
        />
      )}
      <Suspense fallback={null}>
        <PageviewTracker enabled={consent === "granted" && !privateClientPage} />
      </Suspense>
      <AnalyticsNoticeContext.Provider value={showInlineNotice ? notice : null}>
        {children}
      </AnalyticsNoticeContext.Provider>
      {!showInlineNotice && notice}
      {ready && consent !== null && !privateClientPage && (
        <button
          type="button"
          onClick={() => {
            window.localStorage.removeItem(CONSENT_KEY);
            window.location.reload();
          }}
          className="fixed bottom-3 left-3 z-[90] rounded-full border border-black/10 bg-white/90 px-3 py-1.5 text-[11px] font-semibold text-black/55 shadow-sm backdrop-blur hover:text-black"
        >
          Privacy choices
        </button>
      )}
    </>
  );
}
