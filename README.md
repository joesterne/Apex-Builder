# ApexForge — Salesforce Apex Workbench

An interactive Salesforce Apex workbench IDE featuring real-time static analysis, governor limit diagnostics, test coverage heatmaps, SOQL/SOSL analyzers, automated test and utility generators, live Salesforce OAuth/Tooling sync, and installable PWA + local CLI support.

## Key Features

- **Apex Editor & Static Diagnostics**
  - Syntax highlighting, symbol outline, live problem badges, and `Format Apex` support.
  - Built-in bulkification checker (`SOQL`/`DML` in loop detection), custom regex/AST linter rule builder, and trigger execution order analyzer.
  - Inline coverage indicator with a line-by-line execution heatmap popover and detailed test duration breakdowns.
- **Governor Limit Diagnostics & Interactive Chart**
  - Recharts bar visualization comparing cumulative `SOQL` (limit `100`) and `DML` (limit `150`) usage across test steps and total limits.
  - Smooth staggered animations, hover tooltips, `Cumulative Steps` / `Totals vs Limit` views, and **PNG / JSON** export.
  - Zoom & pan toolbar (`Zoom In`, `Zoom Out`, step-window scrubber, start/step/end pan controls, horizontal drag-to-pan, `Fit Y` auto-scaling, and `Reset`).
- **Testing & Utility Generators**
  - Integrated Apex test runner (`Run All Tests`) with pass/fail metrics and execution summaries.
  - **Apex Test Data Factory** generator with bulk record creation (`Account`, `Contact`, `Opportunity`), `@isTest` test stub generator, and DML chunking helper.
- **SOQL & SOSL Analyzers + CSV Reports**
  - Query selectivity, indexed field, and cardinality analysis for SOQL and SOSL queries, plus exportable CSV static analysis reports.
- **Apex AI Architect & Docs Search**
  - Server-side Gemini endpoints (`/api/apex/suggest`, `/api/apex/generate-tests`, `/api/apex/docs-search`, `/api/apex/analyze-soql`, `/api/apex/analyze-sosl`) for deep audits, bulkification rewrites, 200-row `@isTest` generation, and Search-grounded documentation lookup.
- **Salesforce Org Sync (OAuth 2.0 & Tooling API)**
  - Connect Sandbox, Production, or custom My Domain orgs via OAuth 2.0 (`/api/salesforce/auth/*`), inspect tracked diffs, and pull/push Apex metadata (`/api/salesforce/metadata`, `/api/salesforce/deploy`).
- **Installable Locally (CLI + PWA)**
  - Install globally or locally via the `apexforge` CLI binary, or install directly as an offline-capable Progressive Web App.

## Prerequisites

- **Node.js** `20+` (recommended `22+` for native TypeScript execution with `node server.ts` or via `tsx`)
- **npm** `10+`

## Quick Start

1. **Install dependencies:**

   ```bash
   npm install
   ```

2. **Configure environment variables:**

   ```bash
   cp .env.example .env
   ```

   Edit `.env` with your credentials (see [Environment Variables](#environment-variables)).

3. **Run in development mode:**

   ```bash
   npm run dev
   ```

   The server starts on `http://localhost:3000` (with Express serving `/api/*` and Vite middleware serving the frontend).

## Local CLI & Production Installation

Build the production bundle and install the `apexforge` CLI command globally:

```bash
npm run build
npm link
apexforge --port 3000 --open
```

### CLI Options (`apexforge`)

| Flag | Description | Default |
| --- | --- | --- |
| `-p, --port <number>` | Port to listen on | `3000` |
| `--host <address>` | Host address to bind | `127.0.0.1` |
| `--open` | Open the app in your default browser | `false` |
| `--dev` | Run in Vite development middleware mode | `false` |
| `--build` | Rebuild the production bundle before starting | `false` |
| `-v, --version` | Print installed ApexForge version | — |
| `-h, --help` | Show CLI help | — |

You can also run the compiled server directly without linking:

```bash
npm run build
npm start
```

## Environment Variables

Defined in `.env.example`:

| Variable | Required | Description |
| --- | --- | --- |
| `GEMINI_API_KEY` | For AI features | Server-side API key for Apex AI Architect, test generation, docs search, and AI query analysis |
| `APP_URL` | Optional (set in hosted env) | Public base URL used for OAuth redirect URLs and callbacks (defaults locally to `http://127.0.0.1:3000`) |
| `SALESFORCE_CLIENT_ID` | For Live Org Sync | Salesforce Connected App / External Client App OAuth client ID |
| `SALESFORCE_CLIENT_SECRET` | For Live Org Sync | Salesforce Connected App / External Client App OAuth client secret |

> Note: Salesforce Connected App callback URL should match `<APP_URL>/auth/callback` (e.g., `http://127.0.0.1:3000/auth/callback` for local runs).

## Scripts & Testing

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the Express + Vite dev server (`tsx server.ts`) |
| `npm run build` | Build the client bundle and PWA service worker (`vite build`) |
| `npm start` | Start the Express server in production mode (`node server.ts`) |
| `npm run lint` | Run TypeScript type checking (`tsc --noEmit`) |
| `npm run preview` | Preview the built Vite bundle |
| `npm run clean` | Remove `dist` and `server.js` build artifacts |
| `npx tsx --test src/lib/*.test.ts server/*.test.ts` | Run the Node.js unit test suite |

## Project Structure

```text
├── bin/
│   └── apexforge.mjs          # Local CLI entrypoint (`apexforge`)
├── server/
│   ├── salesforceOAuth.ts     # Salesforce OAuth state, tokens & session helpers
│   └── salesforceTooling.ts   # Salesforce Tooling API pull/deploy integration
├── src/
│   ├── components/            # Workbench UI, editor, Recharts & diagnostic panels
│   ├── lib/                   # Apex AST/parser, analyzers, test engine & generators
│   ├── App.tsx                # Main workbench layout and state coordination
│   └── main.tsx               # React entry point
├── server.ts                  # Express server & API routes
├── vite.config.ts             # Vite + Tailwind CSS v4 + PWA configuration
└── .env.example               # Environment variable template
```
