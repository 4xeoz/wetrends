This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

This project uses **Yarn 4** (see the `packageManager` field in `package.json`).
Yarn ships with Node via corepack, so enable it once if you haven't:

```bash
corepack enable
```

Install dependencies and run the development server:

```bash
yarn install
yarn dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Homepage AI guide

The existing homepage is the default. `HOMEPAGE_AVATAR_ENABLED=true` enables the Avatar Hero and permits the server to consider voice requests. The voice server also requires an authorised loopback configuration. Leave the release switch off on public deployments. Set it consistently at build and server start so rendered pages and API routes agree.

To exercise the Avatar Hero with the controlled Anam substitute, bind the server to loopback and use the matching origin.

```bash
HOMEPAGE_AVATAR_ENABLED=true HOMEPAGE_AVATAR_MODE=substitute HOMEPAGE_AVATAR_ORIGIN=http://127.0.0.1:3000 yarn dev --hostname 127.0.0.1 --port 3000
```

In another terminal, run `HOMEPAGE_AVATAR_TEST_ORIGIN=http://127.0.0.1:3000 yarn check:homepage-avatar`. This uses Playwright Chromium. Install it with `yarn playwright install chromium` or set `HOMEPAGE_AVATAR_TEST_CHROME` to a local Chrome executable. The substitute uses synthetic tokens and local provider responses. Keep the release switch on and unset the voice mode to test the Avatar Hero fallback with `--disabled`. Turn the release switch off and run `--release-disabled` to verify the existing homepage and blocked voice endpoint.

In standby, the guide plays the configured Persona's Anam preview silently and loops it. Reduced motion and playback failure show the same Persona's still image. The server reads the widget display configuration for the Persona used to start the Voice session. **Talk To Your Guide** sits on the preview in the Hero, the corner and the enquiry dock. The browser requests microphone access after the visitor chooses it. The site requests a session token after the browser grants microphone access. While the guide starts, the preview shows the status and a Cancel action. After a failed attempt, **Try again** appears when voice is available. [Anam Persona widget display configuration](https://anam.ai/docs/api-reference/personas/get-persona-widget-display-configuration)

Run `HOMEPAGE_AVATAR_TEST_ORIGIN=http://127.0.0.1:3000 node scripts/check-homepage-avatar-standby.cjs` against the same substitute server to check desktop and mobile playback, reduced motion, video failure and the single standby action. Run `HOMEPAGE_AVATAR_TEST_ORIGIN=http://127.0.0.1:3000 node scripts/check-homepage-avatar-availability.cjs` to verify the checking, available and unavailable states.

Run the scroll regression from `website/` against the same substitute server with `HOMEPAGE_AVATAR_TEST_ORIGIN=http://127.0.0.1:3000 node scripts/check-homepage-avatar-scroll.cjs`. It covers the Hero, lower-right guide, and dock above the enquiry steps, including reverse scrolling, direct contact navigation, resize, reduced motion, and Voice session continuity.

Run `HOMEPAGE_AVATAR_TEST_ORIGIN=http://127.0.0.1:3000 node scripts/check-homepage-avatar-captions.cjs` against the same substitute server to verify Live captions for both speakers, switching between speech and text with one microphone request, continuity across the three positions, and clearing drafts and captions when the Voice session ends or the visitor leaves the homepage. The homepage displays the current utterance from Anam's real-time message events or the visitor's submitted text. Drafts and captions stay in memory for the active session. If the guide shows no reply or matching tool event within 12 seconds of a typed question, the composer offers a retry and restores the question when the input is empty.

For the Clipboard regression, start the substitute with `HOMEPAGE_AVATAR_SUBSTITUTE_SCENARIO=clipboard` and run `HOMEPAGE_AVATAR_TEST_ORIGIN=http://127.0.0.1:3000 node scripts/check-homepage-avatar-clipboard.cjs`. On a wide Hero, the copy narrows and the Avatar moves towards the centre as the Clipboard opens along its right edge. At narrower widths the Clipboard extends below the Avatar. The regression checks the responsive layout, reduced motion, continuous opening and closing, and a reversal while the panel is still moving. It also covers corner placement, docking with open cards, reopening for new verified resources, and the enquiry fallback after stale or unsupported results. Add `--typed` to focus on a typed question that produces the Nopeca card, an unsupported typed follow-up, and stale results when switching between speech and typing. Add `--resource-links` to check verified destinations in new tabs and continue the same Voice session with its captions, typed draft, and Clipboard. The mobile form scenario simulates the visual viewport changes of an on-screen keyboard and checks that the notice, input, and Continue remain reachable while the new cards wait.

Run `HOMEPAGE_AVATAR_TEST_ORIGIN=http://127.0.0.1:3000 node scripts/check-homepage-avatar-shoots.cjs` against the same substitute server to check conference photography and video, team headshots, and questions with partial or missing evidence.

The approved source projections in `lib/homepage-avatar/approved-sources.ts` include the six core service pages, every published case study, and the approved Corporate Events and Photoshoots copy. `public:events` links to the Corporate Events page and `public:photoshoots` links to the Photoshoots page. The service projections use the same descriptions, capabilities and process steps as the public pages. Each projection provides the document text and a SHA-256 source revision covering that text and the public card fields. An item from the standalone FAQ requires its own Website Avatar approval before it can enter this corpus.

The awaiting Anam `CLIENT` tool `find_public_resources` accepts a focused `query` and `candidateResourceIds`, such as `case:nopeca`. Configure the Persona to carry the current service into follow-up queries and preserve details that narrow the intent, such as university admissions. The Persona should state the published service and conditions, acknowledge gaps in exact prices, venues or bespoke commitments, and offer `/#contact` or ask one relevant clarifying question.

The SDK's native Knowledge Tool completion event provides turn correlation and optional `documentsAccessed` filenames. Its result has no documented document UUID, revision or passage schema. WeTrends uses the official Knowledge Search API and confirms a returned document UUID and passage against the active revision. The result must also match the question’s topic and scope. Candidate IDs request cards from those results. For a reliably matched typed request about Nopeca or an education website case, the browser uses the visitor’s wording and adds Nopeca as a candidate. It keeps explicit university admissions wording so a follow-up stays in scope. The same verified source provides the tool facts and any applicable Clipboard card. The website checks the exact provider session before retrieving. A USER message can supply a turn ID when speech has not provided one. A later message cannot supersede a known current turn. The app processes the query in memory for the tool request. [Anam SDK tool events](https://anam.ai/docs/javascript-sdk/reference/events#tool-call-events) · [Anam Knowledge Search](https://anam.ai/docs/api-reference/knowledge/search-knowledge-group)

Live validation uses an authorised, controlled loopback run and a saved Persona with the awaiting tool attached and published. Its English configuration, session duration cap, current indexed documents, provider retention and terminal session status are operator acceptance checks. With the release switch on, the server also checks `HOMEPAGE_AVATAR_MODE`, `HOMEPAGE_AVATAR_LIVE_GATE`, the exact loopback origin, `ANAM_API_KEY`, and the configured key, organisation, Persona and Knowledge Group. Configure `HOMEPAGE_AVATAR_ANAM_SOURCE_BINDINGS` as a JSON array of `{ sourceId, documentId, sourceRevision }` for the exact current revisions verified retrievable in that group. An attempt uses one corpus revision. The browser uses a 120-second single-use token, and the server requests recording and transcripts disabled. The attempt UUID is correlation metadata. A separate, short-lived HttpOnly cookie proves browser ownership for attempt status, resource requests, close notices and Clipboard links.

For an approved live run, set `HOMEPAGE_AVATAR_LIVE_GATE=approved` at server startup. Omit `HOMEPAGE_AVATAR_VOICE_START_LIMIT_ENABLED` or set it to `false` to allow repeated sequential Voice sessions in one process. The server ignores `HOMEPAGE_AVATAR_VOICE_START_LIMIT_COUNT` in this mode. Confirm the previous session reached its provider terminal state before the next Start, and stay within the operator's approved allowance and provider capacity.

To set a cumulative limit, add one of these pairs to the approved live server's startup environment.

| Allowed starts per server process | `HOMEPAGE_AVATAR_VOICE_START_LIMIT_ENABLED` | `HOMEPAGE_AVATAR_VOICE_START_LIMIT_COUNT` |
| --- | --- | --- |
| 2 | `true` | `2` |
| 5 | `true` | `5` |

With `true`, enter the count in decimal digits as a safe integer from `2` through `9007199254740991`. A missing or invalid count or a flag other than `true` or `false` blocks live starts and logs a configuration diagnostic. Restart the server to apply configuration changes.

Every validated request that reserves a live token attempt uses one start, even if token minting fails, times out, or the call never connects. All browser tabs share the same count. Refreshing or hanging up leaves the count in place. A new server process starts with a fresh allowance. Once the allowance is used, new starts return HTTP `429` before contacting Anam. An open Voice session can still receive questions, open Resource Cards, and end. Anam account capacity, the single-use token and its expiry, and the server's separate limit on unexpired attempts apply in either start mode.

Both `approved-single-attempt` and `approved-five-attempts` block live starts and log a migration message. To retain the former five-start allowance, switch the gate to `approved` and use the five-start settings above. For the former single-attempt setup, review the approved allowance before switching to `approved`. Choose `false` or configure an approved limit of at least `2`.

Use Node.js 22.18 or later and run `node --test scripts/check-homepage-avatar-voice-start-limit.mjs` from `website/` to verify route approval, cumulative start limits, concurrent starts, and existing Voice session behavior with a synthetic Anam transport.

Use the [controlled English acceptance runbook](docs/homepage-avatar-english-acceptance.md) for provider preflight, the spoken homepage and withdrawal scenarios, and the release decision. Public voice requires a separate rollout decision and deployment configuration.

#### Withdraw or replace active content

For cutover during a controlled run, set `HOMEPAGE_AVATAR_ACTIVE_CORPUS_FILE` to an absolute path to a server-owned JSON file. Its fields are `revision` (a fresh UUID for each publication), `verifiedKnowledgeGroupId` (the verified configured group ID or `null` during cutover), and `bindings` (the approved binding array above). Bindings can carry an `expiresAt` timestamp in ISO 8601 format. Write the whole next manifest to a separate file in the same directory and atomically rename it over the active file. A configured file takes precedence over the startup bindings. Invalid, empty, or unverified manifests suspend new starts.

To withdraw a source when provider cutover still needs verification, publish a new revision with `verifiedKnowledgeGroupId: null`. This invalidates existing calls and clears their Clipboard. Retire the old provider document or otherwise verify that the saved Persona cannot retrieve it. Check the exact currently indexed documents and expected passages in the intended group. Publish another revision with only the verified active bindings. A live binding that expires also suspends new starts until the remaining corpus has been verified and republished. In the substitute, a change in the non-expired bindings ends old calls and leaves the verified remainder available.

The homepage and server check for a new revision while a call is active. Resource Cards open a new browser tab. The destination rechecks the attempt and source revision at navigation time. A stale card opens the existing enquiry section in the new tab. The homepage releases media, clears the Clipboard and offers **Try again** when voice is available. **Start Your Project** in the Hero still opens the enquiry section. The server keeps the old attempt available for exact reconciliation and follows the same authorised stop gate described below. Before starting the next approved live check, confirm the prior call's exact terminal state and the remaining allowance. After a manifest-only change, reuse the running server if the selected Knowledge Group, startup settings and test isolation requirements are the same. Start a separate process when those settings change or the next scenario requires isolation. Verify the saved Persona's effective corpus and the actual in-progress call cutover before release.

To exercise withdrawal through the homepage substitute, run the following from `website/`. Keep the manifest dedicated to this check because the test replaces it with successive snapshots.

```bash
fixture_dir=$(mktemp -d)
node scripts/export-homepage-avatar-sources.mjs --substitute-manifest > "$fixture_dir/active.json"
HOMEPAGE_AVATAR_ENABLED=true HOMEPAGE_AVATAR_MODE=substitute HOMEPAGE_AVATAR_ORIGIN=http://127.0.0.1:3000 \
  HOMEPAGE_AVATAR_ACTIVE_CORPUS_FILE="$fixture_dir/active.json" yarn dev --hostname 127.0.0.1 --port 3000
```

From a second terminal, point `HOMEPAGE_AVATAR_TEST_MANIFEST` at that absolute path and run `HOMEPAGE_AVATAR_TEST_ORIGIN=http://127.0.0.1:3000 node scripts/check-homepage-avatar-withdrawal.cjs`. The check covers opening a still-visible withdrawn Nopeca card in a new tab, withdrawal without a follow-up, late results, expiry, an empty corpus, exact substitute session termination, and fresh calls with still-approved sources.

#### Review the approved corpus

Use Node.js 22.18 or later to list the source IDs, public URLs, current revisions and filenames. Export each approved document separately and use its listed filename for review and handover.

```bash
node scripts/export-homepage-avatar-sources.mjs
node scripts/export-homepage-avatar-sources.mjs --source service:web-design
node scripts/check-homepage-avatar-sources.cjs
```

Record each approved export with the website commit and its source revision. For an authorised provider check, use a new document UUID for each replacement. Confirm that the exact document is `READY` in the intended Knowledge Group. Search that same group for each service and case, including distinctive changed facts. Confirm that the returned document UUID belongs to that export and the approved passage is present with its scope intact. Record the group ID, document UUID, source revision and verified passage before activating its binding. Keep pending versions out of the active manifest. The export and check commands run locally without provider configuration. [Anam document processing](https://anam.ai/docs/personas/knowledge/uploading-documents) · [Anam retrieval verification](https://anam.ai/docs/personas/knowledge/testing)

Once the voice guide is ready, the browser ends the call after 60 seconds of silence from both sides. Set `NEXT_PUBLIC_HOMEPAGE_AVATAR_IDLE_TIMEOUT_MS` before starting the development server or building the site to override the duration in milliseconds. For the controlled lifecycle check, start the substitute server with this value set to `1500`, then run `HOMEPAGE_AVATAR_TEST_ORIGIN=http://127.0.0.1:3000 node scripts/check-homepage-avatar-lifecycle.cjs`. The check covers disconnect, activity on both sides, missing speech-end events and leaving the homepage.

The connection timer starts after the browser grants microphone access. It defaults to 15 seconds. Set `HOMEPAGE_AVATAR_CONNECTION_TIMEOUT_MS` to an integer in milliseconds from 1 to 120,000 to override it. To exercise cancellation and timeout with the substitute, start the loopback server with `HOMEPAGE_AVATAR_CONNECTION_TIMEOUT_MS=1200` and run `HOMEPAGE_AVATAR_TEST_ORIGIN=http://127.0.0.1:3000 node scripts/check-homepage-avatar-startup.cjs`. For discovery without a browser session ID or with an unverified one, run `delayedList delayedListWithUnverifiedHint` or `fuzzyList fuzzyListWithUnverifiedHint` against a substitute server started with the matching `HOMEPAGE_AVATAR_SUBSTITUTE_CLOSE_FIXTURE` value `delayed-list` or `fuzzy-list`.

The browser releases local media immediately. While the page remains open, an unacknowledged close notice can retry twice. If the session ID becomes available later, the browser sends an updated notice. The server can discover the session by its exact attempt label and independently verifies its identity before stopping it. The close response reports `terminal` only after the exact provider session returns both an end time and an exit status. Other results identify a session that requires an operator stop, an unconfirmed end or identity, an unavailable provider, or an attempt for which no session was observed. The live app reads by default. Set `HOMEPAGE_AVATAR_ANAM_ALLOW_STOP=true` only for a controlled run with an explicitly authorised Sessions Write key. The reconciliation window and attempt records are bounded to the running local process.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
