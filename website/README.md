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

The initial approved source is the published Web Design service description in `lib/services-data.ts`. Its source revision is the SHA-256 of that description in UTF-8. The Anam `CLIENT` tool `find_public_resources` awaits its result and accepts a focused `query` and `candidateResourceIds`. The initial candidate ID is `service:web-design`. The app uses the configured Knowledge Search document UUID and returns facts from the current published source after verifying the retrieved passage.

Live validation uses an authorised, controlled loopback run and a saved Persona with the awaiting tool attached and published. Its English configuration, session duration cap, current indexed document, provider retention and terminal session status are operator acceptance checks. The server-only gate checks `HOMEPAGE_AVATAR_MODE`, `HOMEPAGE_AVATAR_LIVE_GATE`, the exact loopback origin, `ANAM_API_KEY`, and the configured key, organisation, Persona, Knowledge Group, document and source revision. It reserves at most one live token attempt per server process. The browser uses a 120-second single-use token, and the server requests recording and transcripts disabled.

Once the voice guide is ready, the browser ends the call after 60 seconds of silence from both sides. Set `NEXT_PUBLIC_HOMEPAGE_AVATAR_IDLE_TIMEOUT_MS` before starting the development server or building the site to override the duration in milliseconds. For the controlled lifecycle check, start the substitute server with this value set to `1500`, then run `HOMEPAGE_AVATAR_TEST_ORIGIN=http://127.0.0.1:3000 node scripts/check-homepage-avatar-lifecycle.cjs`. The check covers disconnect, activity on both sides, missing speech-end events and leaving the homepage.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
