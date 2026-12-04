import posthog from "posthog-js";
import type { AnalyticsEventName, AnalyticsEventProperties } from "./events";

const SITE_NAME = process.env.NEXT_PUBLIC_SITE_NAME || "unknown-site";
export const GA_MEASUREMENT_ID = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID;
const postHogEventConsent = new WeakMap<object, number>();
const internalRoutes = ["/me", "/sign-in"];
let pendingGoogleEvents: [AnalyticsEventName, AnalyticsEventProperties][] = [];
let analyticsEnabled = false;
let consentRevision = 0;
let lastPostHogPageview = "";
let lastGooglePageview = "";
let googleTagReady = false;
let googleTagConfigured = false;

export function isPrivateClientPath(pathname: string) {
  return /^\/(?:recover|pay|book)(?:\/|$)/.test(pathname);
}

function canCapture() {
  return typeof window !== "undefined" && analyticsEnabled && !isPrivateClientPath(window.location.pathname);
}

function isPrivateClientUrl(url: string) {
  try {
    const pathname = new URL(url).pathname;
    return isPrivateClientPath(pathname);
  } catch { return false; }
}

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
  }
}

function guardPostHogTransport() {
  // PostHog 1.413.3 sends batches, retries and pagehide requests through this
  // transport and keeps the event object returned by before_send. Rerun the
  // browser withdrawal regression for queued events when upgrading the SDK.
  const send = posthog._send_request.bind(posthog);
  posthog._send_request = (request) => {
    if (!canCapture()) return;
    const revision = consentRevision;
    const callback = request.callback;
    if (request.timestampMode === "capture-body" && request.data) {
      const { data } = request;
      const batch = Array.isArray(data);
      const events = (batch ? data : [data]).filter((event) => postHogEventConsent.get(event) === revision);
      if (!events.length) return;
      request = { ...request, data: batch ? events : events[0] };
    }
    send({
      ...request,
      callback: callback && ((response) => {
        if (canCapture() && revision === consentRevision) callback(response);
      }),
    });
  };
}

function initializePostHog(apiKey: string) {
  guardPostHogTransport();
  posthog.init(apiKey, {
    // First-party proxy path (see next.config.ts rewrites) so ad blockers
    // that target posthog.com / *.i.posthog.com don't drop the requests.
    api_host: "/ingest",
    ui_host: process.env.NEXT_PUBLIC_POSTHOG_UI_HOST || "https://us.posthog.com",

    opt_out_persistence_by_default: true,
    consent_persistence_name: "wetrends_posthog_consent",
    // Keep native sends behind the transport gate. Compression can defer a
    // request until after that gate has closed.
    disable_compression: true,
    // The client does not use optional PostHog modules loaded via script tags.
    disable_external_dependency_loading: true,

    // App Router does full client-side route transitions without a real
    // page load, so we capture pageviews manually on route change instead.
    capture_pageview: false,

    // Off deliberately. Autocapture fires an event for every click, change and
    // submit anywhere on the site — thousands of `$autocapture` rows a week that
    // nobody queries, on a site where the handful of actions that actually
    // matter are already tracked explicitly in `events.ts`. Turn it back on only
    // to answer a specific question, then turn it off again.
    autocapture: false,

    // Same reasoning: recording every visitor is the definition of capturing
    // everything, and replays are the fastest way through a PostHog quota.
    // Flip to `false` and restore the session_recording block below to re-enable.
    disable_session_recording: true,

    // These features may be enabled by remote PostHog project settings when
    // their local values are left undefined. Keep this implementation limited
    // to the deliberate conversion events below: no interaction maps, inferred
    // frustration signals, performance telemetry or exception capture.
    capture_heatmaps: false,
    capture_dead_clicks: false,
    capture_performance: false,
    capture_exceptions: false,
    disable_surveys: true,
    disable_surveys_automatic_display: true,
    disable_product_tours: true,

    // Bounce rate and time-on-page need this, and it is one event per visit.
    capture_pageleave: true,

    // Signed recovery links grant access; never export them to analytics.
    before_send: (event) => {
      if (!event || !canCapture() || isPrivateClientUrl(String(event.properties?.$current_url || ''))) return null;
      postHogEventConsent.set(event, consentRevision);
      if (event?.properties) {
        for (const key of ['$referrer', '$initial_referrer', '$initial_current_url']) {
          if (isPrivateClientUrl(String(event.properties[key] || ''))) event.properties[key] = '[private client link]';
        }
      }
      return event;
    },

    // Anonymous visitors stay event-only; a profile is only created once
    // someone is identified (e.g. after submitting a form), which keeps
    // free-tier person-profile quota under control.
    person_profiles: "identified_only",

    loaded: (ph) => {
      // Tag every event from this deployment so a single PostHog project
      // can report on multiple client sites, filterable by `site`.
      ph.register({ site: SITE_NAME });

    },
  });
}

function startPostHog() {
  const apiKey = process.env.NEXT_PUBLIC_POSTHOG_KEY;
  if (!apiKey) return;
  if (!posthog.__loaded) initializePostHog(apiKey);

  // The stored site preference is authoritative if a new document starts
  // after the choice was saved but before the vendor SDK could apply it.
  if (posthog.has_opted_out_capturing()) {
    posthog.opt_in_capturing({ captureEventName: false });
    posthog.register({ site: SITE_NAME });
  }
}

function configureGoogleTag() {
  if (!GA_MEASUREMENT_ID || !googleTagReady || !canCapture() || googleTagConfigured) return;
  googleTagConfigured = true;
  window.gtag = function () {
    window.dataLayer?.push(arguments);
  };
  window.gtag("js", new Date());
  window.gtag("config", GA_MEASUREMENT_ID, { anonymize_ip: true, send_page_view: false });
}

export function setAnalyticsEnabled(enabled: boolean) {
  const allowed = enabled && !isPrivateClientPath(window.location.pathname);
  if (allowed === analyticsEnabled) return;
  analyticsEnabled = allowed;
  consentRevision += 1;
  if (!allowed) {
    lastPostHogPageview = "";
    lastGooglePageview = "";
    pendingGoogleEvents = [];
    return;
  }

  if (GA_MEASUREMENT_ID) {
    // gtag.js reads this flag before native transport and cookie writes. Read
    // the live path as well as consent so SDK history listeners cannot beat a
    // React effect to a private route.
    Object.defineProperty(window, `ga-disable-${GA_MEASUREMENT_ID}`, {
      configurable: true,
      get: () => !canCapture(),
    });
    window.dataLayer ??= [];
    configureGoogleTag();
  }
  startPostHog();
}

export function withdrawAnalytics() {
  setAnalyticsEnabled(false);
  if (posthog.__loaded && !posthog.has_opted_out_capturing()) {
    posthog.opt_out_capturing();
    // Reset in-memory identity while persistence is disabled. The SDK reset
    // clears its consent marker, so reapply opt-out before returning.
    posthog.reset(true);
    posthog.opt_out_capturing();
  }
}

export function onGoogleTagReady() {
  googleTagReady = true;
  configureGoogleTag();
  if (!canCapture()) return;
  const url = new URL(window.location.href);
  url.hash = "";
  url.search = url.searchParams.toString();
  captureGooglePageview(url.href);
  for (const event of pendingGoogleEvents) window.gtag?.("event", ...event);
  pendingGoogleEvents = [];
}

export function trackEvent(name: AnalyticsEventName, properties?: AnalyticsEventProperties) {
  if (!canCapture()) return;
  if (posthog.__loaded) posthog.capture(name, properties);
  if (!GA_MEASUREMENT_ID) return;
  if (googleTagConfigured) {
    window.gtag?.("event", name, properties ?? {});
  } else {
    pendingGoogleEvents.push([name, properties ?? {}]);
  }
}

function canTrackPageview(pathname: string) {
  return !isPrivateClientPath(pathname) && !internalRoutes.some((route) => pathname.startsWith(route));
}

function captureGooglePageview(url: string) {
  const pathname = new URL(url).pathname;
  if (!googleTagConfigured || url === lastGooglePageview || !canTrackPageview(pathname)) return;
  lastGooglePageview = url;
  window.gtag?.("event", "page_view", { page_location: url, page_path: pathname });
}

export function capturePageview(url: string) {
  if (!canCapture() || !canTrackPageview(new URL(url).pathname)) return;
  if (posthog.__loaded && url !== lastPostHogPageview) {
    lastPostHogPageview = url;
    posthog.capture("$pageview", { $current_url: url });
  }
  captureGooglePageview(url);
}

export function identifyUser(distinctId: string, properties?: AnalyticsEventProperties) {
  if (!canCapture() || !posthog.__loaded) return;
  posthog.identify(distinctId, properties);
}

export { posthog };
