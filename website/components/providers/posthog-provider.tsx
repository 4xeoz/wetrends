"use client";

import Script from "next/script";
import Link from "next/link";
import {
  Suspense, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode, type Ref,
} from "react";
import { usePathname, useSearchParams } from "next/navigation";
import {
  capturePageview, GA_MEASUREMENT_ID, isPrivateClientPath, onGoogleTagReady, setAnalyticsEnabled, withdrawAnalytics,
} from "@/lib/analytics/posthog";

const CONSENT_KEY = "wetrends_analytics_consent";
const PRIVACY_CHOICES_ID = "analytics-privacy-choices";
type AnalyticsChoice = "granted" | "denied";
type AnalyticsConsent = AnalyticsChoice | null;

function subscribeToConsent(onChange: () => void) {
  window.addEventListener(CONSENT_KEY, onChange);
  return () => window.removeEventListener(CONSENT_KEY, onChange);
}

function readConsent(): AnalyticsConsent {
  const saved = window.localStorage.getItem(CONSENT_KEY);
  return saved === "granted" || saved === "denied" ? saved : null;
}

function useAnalyticsConsent() {
  return useSyncExternalStore<AnalyticsConsent | undefined>(subscribeToConsent, readConsent, () => undefined);
}

export function HomepageAnalyticsNotice() {
  const consent = useAnalyticsConsent();
  const [dismissed, setDismissed] = useState(false);

  useLayoutEffect(() => {
    if (dismissed) document.getElementById(PRIVACY_CHOICES_ID)?.focus({ preventScroll: true });
  }, [dismissed]);

  // Keep the notice's space for the rest of this visit so the Hero stays put.
  if (consent !== null && !dismissed) return null;
  return <AnalyticsNotice inline dismissed={dismissed} onChoice={() => setDismissed(true)} />;
}

function clearAnalyticsIdentifiers() {
  if (typeof window === "undefined") return;

  const isAnalyticsKey = (value: string) => /^(?:_ga(?:_|$)|_gac_|_gid$|_gat(?:_|$)|ph_|__ph_opt_in_out_|posthog)/i.test(value);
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

    const query = searchParams.toString();
    const url = query ? `${window.origin}${pathname}?${query}` : `${window.origin}${pathname}`;
    capturePageview(url);
    // Re-fire on every route change — App Router doesn't trigger the SDK's
    // own pageview capture since there's no full page load.
  }, [enabled, pathname, searchParams]);

  return null;
}

function chooseConsent(next: AnalyticsChoice) {
  if (next === "denied") {
    withdrawAnalytics();
    clearAnalyticsIdentifiers();
  }
  window.localStorage.setItem(CONSENT_KEY, next);
  window.dispatchEvent(new Event(CONSENT_KEY));
}

function AnalyticsChoiceButtons({ choose, declineRef }: {
  choose: (choice: AnalyticsChoice) => void;
  declineRef?: Ref<HTMLButtonElement>;
}) {
  return (
    <>
      <button
        ref={declineRef}
        type="button"
        onClick={() => choose("denied")}
        className="min-h-11 rounded-full border border-white/20 px-4 py-2 text-sm font-semibold text-white hover:bg-white/10"
      >
        Decline
      </button>
      <button
        type="button"
        onClick={() => choose("granted")}
        className="min-h-11 rounded-full bg-[#C72C5B] px-4 py-2 text-sm font-semibold text-white hover:bg-[#A3244A]"
      >
        Allow analytics
      </button>
    </>
  );
}

function AnalyticsNotice({ inline = false, dismissed = false, onChoice }: {
  inline?: boolean;
  dismissed?: boolean;
  onChoice?: () => void;
}) {
  function choose(next: AnalyticsChoice) {
    chooseConsent(next);
    if (onChoice) {
      onChoice();
    } else {
      requestAnimationFrame(() => document.getElementById(PRIVACY_CHOICES_ID)?.focus({ preventScroll: true }));
    }
  }

  return (
    <aside
      aria-label="Analytics preference"
      inert={dismissed}
      className={inline
        ? "mx-auto w-full max-w-2xl rounded-2xl border border-white/15 bg-[#0F0F0F] p-5 text-left text-white shadow-2xl focus-within:[&_button:focus-visible]:outline-white sm:flex sm:items-center sm:justify-between sm:gap-6"
        : "fixed inset-x-4 bottom-4 z-[100] mx-auto max-w-2xl rounded-2xl border border-white/20 bg-[#0F0F0F] p-5 text-white shadow-2xl sm:flex sm:items-center sm:justify-between sm:gap-6"}
    >
      <p className="text-sm leading-relaxed text-white/75">
        We use optional analytics to understand which work brings useful enquiries. Nothing loads until you choose.{' '}
        <Link className="font-semibold text-white underline underline-offset-4" href="/privacy/">Privacy &amp; cookies</Link>
      </p>
      <div data-analytics-choice className="mt-4 flex shrink-0 flex-wrap gap-2 sm:mt-0">
        <AnalyticsChoiceButtons choose={choose} />
      </div>
    </aside>
  );
}

function AnalyticsPreferenceDialog({ consent }: { consent: AnalyticsChoice }) {
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const decline = useRef<HTMLButtonElement>(null);

  function open() {
    dialog.current?.showModal();
    decline.current?.focus({ preventScroll: true });
  }

  function choose(next: AnalyticsChoice) {
    chooseConsent(next);
    dialog.current?.close();
  }

  return (
    <>
      <button
        ref={trigger}
        id={PRIVACY_CHOICES_ID}
        data-analytics-focus-return
        type="button"
        aria-haspopup="dialog"
        onClick={open}
        className="fixed bottom-3 left-3 z-[90] rounded-full border border-black/10 bg-white/90 px-3 py-1.5 text-[11px] font-semibold text-black/55 shadow-sm backdrop-blur hover:text-black"
      >
        Privacy choices
      </button>
      <dialog
        ref={dialog}
        aria-labelledby="analytics-preference-title"
        onClose={() => trigger.current?.focus({ preventScroll: true })}
        className="fixed m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border border-white/20 bg-[#0F0F0F] p-5 text-white shadow-2xl backdrop:bg-black/50 sm:p-6"
      >
        <h2 id="analytics-preference-title" className="text-lg font-semibold">Privacy choices</h2>
        <p className="mt-2 text-sm leading-relaxed text-white/75">
          Optional analytics are {consent === "granted" ? "allowed" : "off"}.{' '}
          <Link className="font-semibold text-white underline underline-offset-4" href="/privacy/" onClick={() => dialog.current?.close()}>
            Privacy &amp; cookies
          </Link>
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <AnalyticsChoiceButtons choose={choose} declineRef={decline} />
          <button
            type="button"
            onClick={() => dialog.current?.close()}
            className="min-h-11 rounded-full px-4 py-2 text-sm font-semibold text-white/75 hover:bg-white/10 hover:text-white"
          >
            Close
          </button>
        </div>
      </dialog>
    </>
  );
}

function AnalyticsControls({ inlineHomepageNotice }: { inlineHomepageNotice: boolean }) {
  const pathname = usePathname();
  const showInlineNotice = inlineHomepageNotice && pathname === '/';
  const privateClientPage = isPrivateClientPath(pathname ?? "");
  const consent = useAnalyticsConsent();
  const enabled = consent === "granted" && !privateClientPage;

  useLayoutEffect(() => {
    setAnalyticsEnabled(enabled);
  }, [enabled]);

  return (
    <>
      {enabled && GA_MEASUREMENT_ID && (
        <Script
          id="wetrends-ga4"
          src={`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(GA_MEASUREMENT_ID)}`}
          strategy="afterInteractive"
          onReady={onGoogleTagReady}
        />
      )}
      <Suspense fallback={null}>
        <PageviewTracker enabled={enabled} />
      </Suspense>
      {!showInlineNotice && consent === null && !privateClientPage && <AnalyticsNotice />}
      {consent && !privateClientPage && <AnalyticsPreferenceDialog consent={consent} />}
    </>
  );
}

export function PostHogProvider({ children, inlineHomepageNotice }: { children: ReactNode; inlineHomepageNotice: boolean }) {
  // The notice and analytics controls subscribe independently of the streamed page.
  return (
    <>
      {children}
      <AnalyticsControls inlineHomepageNotice={inlineHomepageNotice} />
    </>
  );
}
