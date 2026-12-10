# Orbit

**Find your constellation of ideas.**

Orbit helps people at the same event find others who are building something similar. Describe your project in a sentence, get up to three matches, and watch your project light up as a star on the room’s live map.

Built for Supabase Builder Day Toronto. [Open Orbit](https://orbit-supabase-buildersday.vercel.app/) · [Join the map](https://orbit-supabase-buildersday.vercel.app/join) · [View the live wall](https://orbit-supabase-buildersday.vercel.app/wall) · [Builder Day Toronto](https://supabase.com/builderday/city/toronto)

![Orbit homepage with five colored constellations and the Add my project button](docs/screenshots/orbit-home.png)

The homepage uses an interactive example to show how project clusters look, even before the first participant joins.

## From one sentence to a constellation

1. **Join from your phone.** Scan the wall’s QR code, enter a first name, and describe your project in up to 500 characters. You can paste a public GitHub repository or application link and ask Orbit to draft an editable description from it. Orbit creates an anonymous session for you.
2. **Find your closest matches.** Orbit compares your description with active projects and returns up to three matches. If someone has opted in, you can see their contact details on the match card.
3. **See the room take shape.** Each project becomes a star and similar projects form constellations. Browse the wall with pan and zoom, select a star to read its description, or follow the link from your match results to find your own star. Editing a project updates its existing star.

| Mobile join form | Live wall |
| --- | --- |
| <img src="docs/screenshots/orbit-mobile.png" width="240" alt="Mobile join form showing a project link, an AI-generated description, and the source link"> | <img src="docs/screenshots/orbit-wall.png" width="720" alt="Orbit live wall with four sample constellations, a QR code, and the Fit map control"> |

The form contains example input. The wall was captured with illustrative project data supplied only to the screenshot browser.

## Tech stack

| Layer | Tools |
| --- | --- |
| Web app | React 19, TypeScript, Vite, React Router |
| Visualization | Canvas 2D for the interactive homepage, `react-force-graph-2d` for the live wall, `qrcode.react` for the join QR code |
| Backend | Supabase Auth for anonymous sessions, Edge Functions for submissions, Postgres for storage, and Realtime for wall updates |
| Link import | GitHub repository metadata and README, Jina Reader with OpenAI web search as a fallback for app pages, and `gpt-5.4-mini` for description drafts |
| Matching | OpenAI `text-embedding-3-small` with 1,536 dimensions, plus `pgvector` for cosine similarity |
| Expiration | `pg_cron` for periodic cleanup of expired profiles |
| Hosting | Vercel, with SPA rewrites for direct links to `/join` and `/wall` |

## How it works

```mermaid
flowchart LR
    Phone["Mobile join form"] -->|"Anonymous session"| Auth["Supabase Auth"]
    Phone -->|"Project description and session token"| Edge["Orbit Edge Function"]
    Edge -->|"Project description"| OpenAI["OpenAI embeddings"]
    Edge -->|"Save star and find matches"| DB["Postgres and pgvector"]
    DB -->|"Star changes"| Realtime["Supabase Realtime"]
    Realtime -->|"Refresh the map"| Wall["Live wall"]
    Wall -->|"Read active stars and links"| DB
```

The Edge Function verifies the session and generates an embedding from the description. A single database operation saves the project under its anonymous user ID and returns its closest active matches. The wall reads stars and links through `wall_snapshot()` and refreshes after Realtime events or reconnects. A periodic refresh also picks up expirations.

### Privacy and expiry

- The event map can display your first name and project description. Orbit sends the description to OpenAI to generate its embedding.
- The optional link import uses the GitHub API for repositories and a public page reader for application URLs. It sends the public project content to OpenAI to suggest a draft. Only the final description you submit appears on the wall.
- Sharing contact details is opt-in. Contact data stays outside the public wall and is included in a match response only while consent is active.
- A star expires 24 hours after its first submission. Editing preserves the original deadline. Expired profiles are filtered out of the wall and matches. A scheduled job removes the public star and clears its stored embedding and contact details.

## How we built it

We used Codex to develop three parts in parallel and agreed on the interfaces first.

1. **Backend.** Define the submission and snapshot contracts, then implement session verification, embeddings, matching, consent, and expiration.
2. **Mobile flow.** Build the form and match cards around the submission contract. Reuse the anonymous session so a participant can edit the same project.
3. **Live wall.** Build the graph around the snapshot contract. Use star IDs to preserve positions across edits and animate only newly added stars and links.

We brought the three parts together in a Vite app, deployed it, and exercised the public flow in two independent browser sessions. The first submission returned zero matches on an empty wall. The second matched it and appeared on the open wall. We also checked that editing kept the star count stable, revoking consent hid contact in the next match response, expiry removed the star from both views, and the QR code opened the landing page.

## Run locally

Use Node.js 24 and npm in a checkout that includes the Vite frontend. The homepage preview runs on its own. The join form and live wall use a hosted Supabase project.

```bash
npm ci
cp .env.example .env.local
```

Set the values in `.env.local` using your Supabase project URL and publishable key.

```dotenv
VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=YOUR_PUBLISHABLE_KEY
```

```bash
npm run dev
```

| Route | Purpose |
| --- | --- |
| `/` | Interactive example map and links to the live app |
| `/join` | Mobile project submission and matches |
| `/wall` | Live graph, builder count, and join QR code |

Run `npm run build` for TypeScript checks and the production build. Run `npm run preview` to serve that build locally.

### Set up your own backend

Create a Supabase project and sign in with the Supabase CLI. The following commands use the Supabase CLI 3.x. Replace `YOUR_PROJECT_REF` with your project reference.

```bash
supabase login
export ORBIT_PROJECT_REF=YOUR_PROJECT_REF

supabase config push --remote="$ORBIT_PROJECT_REF"
supabase db push --remote="$ORBIT_PROJECT_REF" --skip-vault
```

The config enables anonymous sign-ins. The migration sets up the tables, database functions, Realtime publication, and cleanup job. Add `OPENAI_API_KEY` to your project's **Edge Function Secrets**, then deploy the function. Keep that key server-side. The browser needs only the two `VITE_SUPABASE_*` values above.

```bash
supabase functions deploy orbit --remote="$ORBIT_PROJECT_REF" --use-api
```

### Deploy on Vercel

Import the Vite project into Vercel and add the two `VITE_SUPABASE_*` variables to the production environment before deploying. The rewrites in `vercel.json` handle direct links to the join form and wall, and `index.html` contains the page metadata.

## License

MIT. [License text](LICENSE)
