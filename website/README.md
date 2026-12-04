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

The homepage shows the static preview and normal site links with the voice guide disabled by default. To exercise the same homepage with the controlled Anam substitute, bind the server to loopback and use the matching origin.

```bash
HOMEPAGE_AVATAR_MODE=substitute HOMEPAGE_AVATAR_ORIGIN=http://127.0.0.1:3000 yarn dev --hostname 127.0.0.1 --port 3000
```

In another terminal, run `HOMEPAGE_AVATAR_TEST_ORIGIN=http://127.0.0.1:3000 yarn check:homepage-avatar`. This uses Playwright Chromium. Install it with `yarn playwright install chromium` or set `HOMEPAGE_AVATAR_TEST_CHROME` to a local Chrome executable. The substitute uses synthetic tokens and local provider responses. Run the check with `--disabled` against a server started with the voice mode unset to check the normal site fallback.

For the Clipboard regression check, start the substitute with `HOMEPAGE_AVATAR_SUBSTITUTE_SCENARIO=clipboard` and run `HOMEPAGE_AVATAR_TEST_ORIGIN=http://127.0.0.1:3000 node scripts/check-homepage-avatar-clipboard.cjs`. It exercises Nopeca followed by unsupported university admissions, delayed replies, approved evidence and the existing enquiry link in the homepage.

Run `HOMEPAGE_AVATAR_TEST_ORIGIN=http://127.0.0.1:3000 node scripts/check-homepage-avatar-shoots.cjs` against the same substitute server to check conference photography and video, team headshots, and questions with partial or missing evidence.

The approved source projections in `lib/homepage-avatar/approved-sources.ts` include the six core service pages, every published case study, and the approved Corporate Events and Photoshoots copy. `public:events` links to the Corporate Events page and `public:photoshoots` links to the Photoshoots page. The service projections use the same descriptions, capabilities and process steps as the public pages. Each projection provides the document text and a SHA-256 source revision covering that text and the public card fields. An item from the standalone FAQ requires its own Website Avatar approval before it can enter this corpus.

The awaiting Anam `CLIENT` tool `find_public_resources` accepts a focused `query` and `candidateResourceIds`, such as `case:nopeca`. Configure the Persona to carry the current service into follow-up queries and preserve details that narrow the intent, such as university admissions. The Persona should state the published service and conditions, acknowledge gaps in exact prices, venues or bespoke commitments, and offer `/#contact` or ask one relevant clarifying question.

The SDK's native Knowledge Tool completion event provides turn correlation and optional `documentsAccessed` filenames. Its result has no documented document UUID, revision or passage schema. WeTrends uses the official Knowledge Search API and confirms a returned document UUID and passage against the active revision. The same verified source provides the tool facts and any applicable Clipboard card. The website uses the SDK's current user-turn evidence and checks the exact provider session before retrieving. The app processes the query in memory for the tool request. [Anam SDK tool events](https://anam.ai/docs/javascript-sdk/reference/events#tool-call-events) · [Anam Knowledge Search](https://anam.ai/docs/api-reference/knowledge/search-knowledge-group)

Live validation uses an authorised, controlled loopback run and a saved Persona with the awaiting tool attached and published. Its English configuration, session duration cap, current indexed documents, provider retention and terminal session status are operator acceptance checks. The server-only gate checks `HOMEPAGE_AVATAR_MODE`, `HOMEPAGE_AVATAR_LIVE_GATE`, the exact loopback origin, `ANAM_API_KEY`, and the configured key, organisation, Persona and Knowledge Group. Configure `HOMEPAGE_AVATAR_ANAM_SOURCE_BINDINGS` as a JSON array of `{ sourceId, documentId, sourceRevision }` for the exact current revisions verified retrievable in that group. An attempt uses one corpus revision. The gate reserves at most one live token attempt per server process. The browser uses a 120-second single-use token, and the server requests recording and transcripts disabled.

#### Review the approved corpus

Use Node.js 22.18 or later to list the source IDs, public URLs, current revisions and filenames. Export each approved document separately and use its listed filename for review and handover.

```bash
node scripts/export-homepage-avatar-sources.mjs
node scripts/export-homepage-avatar-sources.mjs --source service:web-design
node scripts/check-homepage-avatar-sources.cjs
```

Record each approved export with the website commit and its source revision. For an authorised provider check, use a new document UUID for each replacement. Confirm that the exact document is `READY` in the intended Knowledge Group. Search that same group for each service and case, including distinctive changed facts. Confirm that the returned document UUID belongs to that export and the approved passage is present with its scope intact. Record the group ID, document UUID, source revision and verified passage before activating its binding. Keep pending versions out of the active manifest. The export and check commands run locally without provider configuration. [Anam document processing](https://anam.ai/docs/personas/knowledge/uploading-documents) · [Anam retrieval verification](https://anam.ai/docs/personas/knowledge/testing)

Once the voice guide is ready, the browser ends the call after 60 seconds of silence from both sides. Set `NEXT_PUBLIC_HOMEPAGE_AVATAR_IDLE_TIMEOUT_MS` before starting the development server or building the site to override the duration in milliseconds. For the controlled lifecycle check, start the substitute server with this value set to `1500`, then run `HOMEPAGE_AVATAR_TEST_ORIGIN=http://127.0.0.1:3000 node scripts/check-homepage-avatar-lifecycle.cjs`. The check covers disconnect, activity on both sides, missing speech-end events and leaving the homepage.

The connection timer starts after the browser grants microphone access. It defaults to 15 seconds. Set `HOMEPAGE_AVATAR_CONNECTION_TIMEOUT_MS` to an integer in milliseconds from 1 to 120,000 to override it. To exercise cancellation and timeout with the substitute, start the loopback server with `HOMEPAGE_AVATAR_CONNECTION_TIMEOUT_MS=1200` and run `HOMEPAGE_AVATAR_TEST_ORIGIN=http://127.0.0.1:3000 node scripts/check-homepage-avatar-startup.cjs`. To check discovery without a browser session ID, run the script with `delayedList` or `fuzzyList` against a substitute server started with the matching `HOMEPAGE_AVATAR_SUBSTITUTE_CLOSE_FIXTURE` value `delayed-list` or `fuzzy-list`.

The browser releases local media immediately. The close response reports `terminal` only after the exact provider session returns both an end time and an exit status. Other results identify a session that requires an operator stop, an unconfirmed end or identity, an unavailable provider, or an attempt for which no session was observed. The live app reads by default. Set `HOMEPAGE_AVATAR_ANAM_ALLOW_STOP=true` only for a controlled run with an explicitly authorised Sessions Write key. The reconciliation window and attempt records are bounded to the running local process.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
