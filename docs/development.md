# Development guide

Shunkan is a hosted Next.js application. Payload owns admin and the database. Teaching and practice use native Pi agents and server-owned conversation records; the browser projects those records into the transcript, docks and knowledge graph. The Electron shell is not part of this fork.

Start here for local work. The [architecture reference](architecture.md) describes the shipped runtime and its boundaries; [prompt composition](../src/agent/prompts/README.md) describes source fragments and user overrides. Older vision/build-plan documents record design history, not the current implementation contract.

## Setup and commands

Use Node 24.22 or newer with pnpm 10.28, compatible with the lockfile and native dependencies. CI uses **Node 26**. From the repository root:

```bash
pnpm install           # install the locked dependencies
pnpm run dev           # Next development server, normally http://localhost:3300

pnpm run build         # production Next build
pnpm start             # serve the production build with Next
```

The local stack (Mongo, Silo, PM2) is direnv-owned. On a fresh checkout, create `.secrets.env` or `secrets.env` in this directory or a parent directory first: `.envrc` exits when neither file is found. After `direnv allow`, `dev start` starts Mongo, Silo, and the Next app. `dev stop` stops that worktree's processes. `dev logs` tails the app. Ports sit on the worktree offset from the bases in `.envrc` (app 3300, Mongo 27317, Silo 9300).

Payload, Mongo, and the public URL are required to boot: `PAYLOAD_SECRET`, `MONGODB_URI`, and `NEXT_PUBLIC_URL`. `pnpm run seed` creates the Payload super-admin when `SEED_SUPERADMIN_EMAIL` and `SEED_SUPERADMIN_PASSWORD` are exported in the process environment. That command runs `tsx` directly and does not load `.env.local`.

No gateway key is required just to start the UI. Model calls are provisioned through the Vercel AI SDK and [AI Gateway](https://vercel.com/docs/ai-gateway). Set `AI_GATEWAY_API_KEY` for local and non-Vercel hosts; a Vercel deployment can use OIDC instead. Choose strong, cheap, and vision slots from gateway model ids (`creator/model`). There are no factory model choices. Per-provider API keys, the custom OpenAI-compatible endpoint, and ChatGPT/Codex or other subscription logins do not authenticate these calls. Existing sessions keep their explicit conversation model; background roles use their own settings resolution.

## Configuration and credentials

Hosted runs (`MONGODB_URI` set, `NODE_ENV` not `test`, unless `LH_STORE=file`) write mutable records into the Payload collection `learner-records`. `LH_STORE=database` forces that path. `NODE_ENV=test` and `LH_STORE=file` keep files under `LH_DATA_DIR` (default repo `data/`). Each document keeps the old relative path and the same JSON or JSONL body. Shipped prompts stay on disk. `debug/` traces and one-run scratch files stay on disk.

Non-secret preferences live in each profile's `settings.json` under that data root. The record stores explicit deltas; absent fields resolve through `src/core/settings.ts` and `src/core/settings-resolution.ts`. Model slots/overrides are settings, not environment variables. Prompt override files live under the same profile root, with explicit switches in `agent.prompts`.

Secrets and machine-specific paths may be supplied through the process environment or `.env.local` in ordinary Next development. Supported API keys can also be managed in Settings. The key seam reads the configured auth file and reflects saved values at runtime; a real environment value takes precedence over the saved file value. API keys, search keys, dictation, and subscription credential files stay install records: every profile on the process uses the same ones. `GET /api/keys` returns no key material to a profile that is not the product admin. Provider names stay.

| Configuration | Purpose |
|---|---|
| `PAYLOAD_SECRET` | Payload secret. Required. |
| `MONGODB_URI` | Mongo connection. Required for Payload and, on a hosted process, for `learner-records`. |
| `NEXT_PUBLIC_URL` | Public origin of this install. Required. |
| `SEED_SUPERADMIN_EMAIL` / `SEED_SUPERADMIN_PASSWORD` | Optional seed for the Payload super-admin. |
| `AI_GATEWAY_API_KEY` | Provisions model calls through the Vercel AI Gateway. Optional on Vercel, where OIDC can authenticate instead. |
| `DEEPSEEK_API_KEY` | Owner DeepSeek key. Trial calls to DeepSeek send it as gateway BYOK so they spend DeepSeek credits. If it is unset, the gateway uses a DeepSeek credential already saved on the AI Gateway dashboard. |
| `TRIAL_INVITE_CODE` | The one university-trial invite. Absent means nobody can redeem it. Shorter than 8 characters is refused. |
| `STRIPE_RESTRICTED_ACCESS_KEY` | Restricted key (`rk_…`) with Billing meter events write. Treat it as a secret: keep it out of logs, commits, and shared channels. Sent on gateway requests so AI Gateway can emit `token-billing-tokens` events. Not used to create charges. A missing value refuses the model call unless this install opts out. Local tests (`NODE_ENV=test`) keep a documented bypass. |
| `STRIPE_BILLING_RESTRICTED_KEY` | Restricted key for Checkout, customers, subscriptions, credit grants, the Customer Portal, and credit-balance reads. Separate from the meter-write key. A missing value refuses the model call unless this install opts out. Local tests (`NODE_ENV=test`) keep a documented bypass. |
| `STRIPE_WEBHOOK_SECRET` | Signing secret for `POST /api/billing/webhook`. Absent: the route returns 503. |
| `STRIPE_BASIC_PRICE_ID` | Stripe Price id for the licensed Basic subscription. The monthly price lives only in the Payload `pricing` global. |
| `STRIPE_TOKEN_PRICE_ID` | Metered price on the existing meter `token-billing-tokens`. Credit grants apply only to this price. |
| `SHUNKAN_BILLING_MODE` | Optional. Unset keeps the spend gate fail-closed when a billing key is missing. `off` skips that key check on a non-commercial install. Vercel ignores `off` and stays commercial. |
| Family `stripeCustomerId` | One `cus_…` per Payload user, copied onto each of that user's profiles. Checkout creates it with idempotency key `shunkan_customer_<ownerId>`. Sent as `stripe-customer-id` for that family's model calls. Both Stripe headers must be present or the gateway does not meter the request. |
| `TAVILY_API_KEY` / `BRAVE_API_KEY` / `EXA_API_KEY` / `FIRECRAWL_API_KEY` / `OLLAMA_API_KEY` | Optional search adapters. Research remains available without a search key and can fetch known URLs. Model-chosen fetches refuse non-public addresses after DNS. |
| `DEEPGRAM_API_KEY` | Optional dictation: short-lived token minting on the server; audio streams directly from the browser to Deepgram. |
| `CHROME_PATH` | Optional Chrome/Chromium executable. Visual jobs render with resvg when Chrome is missing. Demo dispatch stays off. PDFs use native rendering. |
| `LH_DATA_DIR` | Relocates the install data root; default is repo `data/`. Tests and `LH_STORE=file` keep files there. |
| `LH_AUTH_FILE` | Relocates the API-key credential file; default is repo-root `auth.json`, separate from `data/`. |
| `LH_STORE` | `file` keeps the throwaway directory. `database` forces Mongo even under the test runner. |

Auth files are owner-only plaintext, not an encrypted vault. Keep `.env.local`, auth/connection files and learning data out of commits and build artifacts. Do not copy a personal profile into fixtures or a reproduction workspace.

[Compaction and accounting](compaction-accounting.md) covers context fitting, usage and current-catalog pricing. There is no generated local rate-table maintenance step.

### Accounts and profiles

A product page with no Payload session redirects to `/login`. The unsigned university trial is the exception while that trial has not signed up. `/login` offers sign-in and sign-up. Public Better Auth signup stays disabled. Account creation is `POST /api/account/signup`, which uses the admin create and then signs the new user in. A taken email returns 409 `"That email is already an account."` Signup sets `emailVerified: true`. Account signup creates Payload role `user`. A Payload `user` is not a product admin and is not a Payload admin.

One Payload user owns many profiles. The parent pays once. Learners open profiles under that account. `ownerId` lives on the profile in `users.json`. Profile lists are limited to the signed-in account. Opening or creating a profile for a different user is refused. A profile cookie is ignored when a Payload session is present and the profile belongs to a different account.

Each owned profile keeps its own learner records under `<data dir>/users/<id>/` (chats, graph, jobs, `settings.json`, prompt overrides, debug logs). Install-wide files stay at the data-dir root: `users.json` (the profiles), `host.json` (restricted sign-ups), `sessions.json` (which browser has which profile open), `pin-attempts.json` (failed PIN counts), `trial.json` (the university-trial redemption), `plugin-choices.json` (each household's plugin toggles), and the model cache. The first profile created on an empty install is the product admin; on an install that already has records, it claims them (they move into its folder). Later profiles are members. Without `users.json` the install is unclaimed and learner paths resolve to the data-dir root, which is what tests and the pre-profiles layout rely on.

`restrictedSignups` remains the install switch on `host.json`, default false. It gates profile creation. It does not gate account signup. Profile names are at most 32 characters. The current check compares a name against every profile on the install and returns `"Another profile already has that name."` A PIN, if set, is 4–8 digits, stored as an argon2id hash (`pinHash`). Leftover plaintext is rewritten by `pnpm exec tsx scripts/hash-profile-pins.ts` (dry-run by default, `--write` to save). The script refuses production unless both `--write` and `--allow-production` are set, so an operator can run the write once after deploy. Five failed PINs lock that profile, and the same count locks the client IP, for 15 minutes, doubling on each later lockout. `lh_session` lasts 30 days and slides on use. Changing a PIN ends that profile's sessions. Anyone with access to the data directory can still read learner records.

Existing profiles with no `ownerId` stay unowned until an operator attaches them. There is no attach screen and no migration. Those profiles disappear from every account's list and cannot be unlocked. Checkout on an unowned profile returns that an operator attaches it first. The product admin billing report skips profiles with no `ownerId`.

There are two admins. The product admin is the first profile, role `admin` in `users.json`. That profile can restrict profile sign-ups, edit profiles, delete members, and read each owned family's Stripe status, remaining credit, and last failed payment. The Payload admin is a Better Auth user with role `admin` or `super-admin`. Pricing, feature flags, and the plugins global are Payload-admin only. `PUT /api/users/host` requires the caller profile to belong to the signed-in account.

### University trial

`TRIAL_INVITE_CODE` is one code, at least 8 characters. The owner profile has to exist first. Redeeming the code creates a member profile, not an admin, and pins the main agent and both support tiers to DeepSeek V4.1 Flash (`deepseek/deepseek-v4.1-flash`) through the AI Gateway. Those calls send `DEEPSEEK_API_KEY` as request-scoped BYOK when the key is set, so they spend the owner's DeepSeek credits. The same trial includes one GPT-Sol chat on `openai/gpt-6.1-sol`. That session ends when its first reply lands, or when the friend ends it. Until they sign up, further turns, new chats, and note imports are refused. Trial signup creates one Better Auth user and writes `ownerId` onto the one new trial profile. The university trial does not bill the friend. After signup, that owned profile falls under the family spend gate like any other owned profile. GPT-Sol is billed by the gateway; this app does not name a price for it.

### Pricing

Basic is a licensed subscription (`STRIPE_BASIC_PRICE_ID`). The monthly price and the commission live only in the Payload global `pricing`, fields `monthlyPriceMxn` and `commissionPercent`. Neither field is required and neither has a default. A Payload admin sets them in the private admin. This guide does not name those values. Checkout waits while the global is empty. A Basic invoice webhook answers 503 so Stripe retries after an admin sets the global. The dashboard Price must match the global; the app does not read the Price unit amount.

The monthly token grant is created from `invoice.paid` (`subscription_create` and `subscription_cycle`). The grant requires the Basic line amount on that invoice. Invoice-wide amount paid is not enough when that line is unpaid or discounted. The grant applies only to `STRIPE_TOKEN_PRICE_ID`, the metered price on the existing meter `token-billing-tokens`, and it expires at the end of the period. Unused monthly credit is not spendable after the period ends. The grant cannot reduce the licensed charge.

One Stripe customer belongs to one Payload user and is copied onto each of that user's profiles. A second Basic checkout is refused while a Basic subscription is active or past due. A token-only subscription does not count as Basic. If two Basic subscriptions are created together, the newer one is canceled and does not receive a monthly grant. The oldest live Basic stays.

Recharge is a one-time Checkout payment. The full amount paid becomes a credit grant with no expiry, spent after the monthly grant. Settings → Billing starts both checkouts and opens the Stripe Customer Portal. `POST /api/billing/webhook` must receive `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `invoice.paid`, `invoice.payment_failed`, `customer.subscription.created`, `customer.subscription.updated`, and `customer.subscription.deleted`. A failed payment or a subscription change re-reads live Stripe status and the last failed payment, and clears the credit-pool cache, so the product admin view does not wait for the next model call. The spend gate and that admin view still read Stripe themselves.

Remaining credit pages upcoming-invoice preview lines from the preview's own lines URL. Stripe prefixes a preview id with `upcoming_in`, and that id is not the invoice id on the lines URL. If those extra pages cannot be read, the billing view uses the first page of preview lines.

The spend gate blocks an active profile with no Stripe customer. A missing metering key or billing key also refuses the model call. `NODE_ENV=production` alone does not mark an install commercial. The default is fail-closed. A non-commercial install sets `SHUNKAN_BILLING_MODE=off` to skip that key check. Vercel always counts as commercial, and that opt-out does not apply there. Local tests (`NODE_ENV=test`) keep a documented bypass. When both billing keys are present, the call is allowed only while the subscription is `active`. Past due, canceled, and no subscription block even if pay as you go is on. A failed subscription read blocks. Before a gated model call, the server reads the Payload global `feature-flags`, checkbox `payAsYouGo` (default false). The decision in `decideSpend` is monthly tokens, then recharge, then pay as you go only when that checkbox is on. When it is off and both pools are empty, the call is not sent. With the flag on, the merges do not set a further ceiling. Stripe is the ledger. The app does not store a balance or a debt.

The product admin screen reads each owned family's status, remaining credit, and last failed payment from Stripe, and shows a failed read instead of "no subscription".

Dashboard setup that this repo cannot create for you:

1. Keep the meter event name `token-billing-tokens` with dimensions `model` and `token_type`. Do not create a second meter.
2. Create a licensed recurring monthly price in MXN that matches the Payload `pricing` global, and set `STRIPE_BASIC_PRICE_ID`. Checkout waits while that global is empty. A paid invoice whose currency is not MXN creates no monthly grant.
3. Create a metered price in MXN on that same meter and set `STRIPE_TOKEN_PRICE_ID`. Credit grants apply only to this price.
4. Create a restricted key that can write customers, Checkout Sessions, subscriptions, subscription items, credit grants, invoices, and Customer Portal sessions, and can read credit balance summaries. Set it as `STRIPE_BILLING_RESTRICTED_KEY`. Leave `STRIPE_RESTRICTED_ACCESS_KEY` as the meter-events-only key the gateway sends.
5. Add the webhook endpoint `https://<host>/api/billing/webhook` for the events above and set `STRIPE_WEBHOOK_SECRET`.

### File tools and learner images

Learner file tools (`ls`, `find`, `grep`, `read`) stay inside the active profile. A missing path, a relative path, and `~` resolve inside that profile's learner-records prefix. They do not use the server home. An absolute path outside the prefix is refused. A symlink whose target leaves the folder is refused. Canonical paths are checked before I/O. The tools stay read-only.

Drawing-pad uploads write metadata to the private Payload collection `learner-images` with `profileId` and a unique filename. The bytes themselves live under `LH_DATA_DIR/learner-images` (default `data/learner-images`) on the server filesystem. The product route reads that file for the owning profile only. Sending waits until the upload finishes. Payload access on the collection is admin-only. There is no public URL. Those image files must persist with the install; a Mongo-only backup does not restore them.

### Plugins

The Payload global `plugins` is the allowlist. It has one admin checkbox each for flashcards, the drawing pad, and rich code blocks. All default off. There is no plugin directory and no upload of plugin code. A signed-in user can turn on only a plugin the admin checked. Toggles apply to the open chat without a remount. Choices are stored per household `ownerId` in `plugin-choices.json`. Flashcard review makes no model call. Generation from a file path stays out. Rich-code fences default off.

Demo dispatch stays off. `dispatch` returns before creating a job. `runDemoJob` returns before the builder.

## Source map

| Work area | Start with |
|---|---|
| Turn admission, persistence and live streams | `src/server/chat-handler.ts`, `turn-service.ts`, `turn-runs.ts`, `pi/ui-stream.ts` |
| Native input/record/UI projection | `src/core/input-events.ts`, `native-messages.ts`, `view.ts`; `components/session-core.ts` |
| Agent prompts and tool registries | `src/agent/teacher-agent.ts`, `prompt-segments.ts`, `tools.ts`, `tools/practice.ts` |
| Async workers and result delivery | `src/agent/subagents/runner.ts`, `src/server/jobs.ts` |
| Graph extraction, coverage and derivation | `src/agent/subagents/extraction.ts`, `src/core/coverage.ts`, `graph.ts` |
| Notes/PDF import and local conversion | `components/notes-import.tsx`, `app/api/graph/import/route.ts`, `src/agent/subagents/pdf-markdown.ts` |
| Stores and resolved settings | `src/server/stores.ts`, `src/store/`, `src/core/settings-resolution.ts` |
| Accounts, profiles, billing, plugins | `src/server/account.ts`, `users.ts`, `stripe-billing.ts`, `billing-gate.ts`, `plugins.ts` |
| Provider/model configuration | `src/agent/models.ts`, `src/server/model-catalog.ts` |
| Push notifications | `src/core/events.ts`, `src/server/events-stream.ts`, `components/server-events.tsx` |
| Local stack (Mongo, Silo, PM2, preview, agent) | `direnv allow` (Nix flake puts `dev` on PATH), `devenv/dev.sh`, `.envrc` |

PDF note imports use the same extraction pipeline after local conversion to page-marked Markdown by `src/agent/subagents/pdf-markdown.ts`.

Chat sessions are durable workflow runs. One session workflow per chat uses token `session:${chatId}`. Hosted requests use `start` and `resumeHook`. A hosted step re-enters the signed-in learner profile.

The import law is the specific set of ESLint zones in `eslint.config.mjs`: shell imports into `src/` go through the designated barrels; core cannot import the IO layers; agents cannot import server/store adapters. It does not mechanically enforce every architectural convention. Read the relevant installed Next guide under `node_modules/next/dist/docs/` before changing framework-facing code.

## Data and safe local work

Chats are native conversation JSON, jobs are JSON, and the graph combines proposition/chain/checkpoint/coverage JSONL with JSON maps for sources and presentation state. Practice is conversational `kind: "practice"` chat history, not a separate problem-set database. See [storage and compatibility](architecture.md#8-storage-and-compatibility) before changing formats: chat versions, the graph-family sidecar and settings versions have different read/write policies.

For an isolated reproduction, create a disposable data directory and a separate empty `{}` auth file, then set both paths for the process you launch:

```bash
LH_DATA_DIR=/absolute/path/to/scratch/data \
LH_AUTH_FILE=/absolute/path/to/scratch/auth.json \
LH_STORE=file \
pnpm run dev -- --port 3301
```

Those variables isolate app records and saved API keys. Ambient provider environment variables still win. Learner file tools stay inside the active profile's prefix. An isolated data root is still not a credential sandbox: keys remain process-wide. Use fake providers/fixtures for automated reproduction and avoid ambient credentials or personal files.

Normal development does not require importing/backfilling a personal corpus. Maintenance helpers under `scripts/` may write the selected data root or invoke model stages; inspect their current implementation and wiring before use rather than treating historical comments as a safe migration recipe. Do not run a separate writer against a live profile. Store-module initialization can itself have effects (including removal of retired graph ledgers), so use fixtures/copies rather than importing production stores to inspect irreplaceable data.

`LH_PROVIDER_EVENTS=1` enables raw provider-event debugging under the selected data root. These traces can contain lesson/provider content; treat them as private diagnostic data, not routine logs to publish.

For background-worker behavioral inspection, use `LH_BACKGROUND_CAPTURE=auditor`, a comma-separated role list such as `auditor,extractor`, or `all`. This covers the shared worker runner (`researcher`, `demoBuilder`, `extractor`, `auditor`) and the separate image-in-the-loop workers (`visualMaker`, `pdfReader`), not foreground teaching/probing. For example:

```bash
LH_BACKGROUND_CAPTURE=auditor pnpm run dev
```

The flag must reach the **Next server** process. Restart an existing server to change the flag. Captures are off by default and written locally to `<data root>/debug/background-captures/<role>-<run ID>.json`, one file per worker run. Each model turn replaces the previous request body and reply; the final file retains the last request, its final assistant response/error, and its tool results. Earlier tool calls/results and returned thinking remain in the conversation replayed by that last request. Compact per-turn timings remain without duplicated request bodies.

`request.format` is `provider` when the adapter exposes its outgoing payload, or `context` for the model-facing conversation when it does not. The latter is not an HTTP wire capture. Captures do not enable thinking or recover reasoning a provider does not return. Configure model/thinking settings normally. Request options, credentials and HTTP headers are not recorded; recognized credential/header fields nested in payloads are redacted. Files are owner-only on POSIX systems. Serialization/disk errors do not fail workers. Captures contain private source/graph content, have no automatic expiry, and should be reviewed before sharing and deleted manually when no longer needed. This flag does not change model selection, instructions, retries or timeouts.

## Adding a language

English is the source of truth; anything untranslated falls back to it.

1. **Register it** in `APP_LANGUAGES` (`src/core/i18n.ts`): id, native label, Deepgram dictation code.
2. **UI copy** — copy `src/core/i18n/es/` to `src/core/i18n/<id>/` (one file per surface, typed against the English keys) and add it to `DICTIONARIES`.
3. **Teacher prompts** — mirror `src/agent/prompts/` under `src/agent/prompts/locales/<id>/` (plus `system-prompt.md`). Translate prose only: tool names, backticked identifiers and markers stay verbatim.
4. **Worker prompts** — add `src/agent/subagents/locales/<id>.ts` and register it in `worker-prompts.ts`; add an `<id>` entry to the `Localized` maps (compaction prompts in `src/core/compaction.ts` and `src/server/compaction.ts`).
5. **Run `pnpm test`** — the dictionary and prompt-coverage tests list anything missing or any identifier lost in translation.

## Checks

```bash
pnpm test              # node:test via tsx: injected engines, fixtures and fake transports; throwaway data dir
pnpm run typecheck     # tsc --noEmit
pnpm run lint          # ESLint, including import restrictions
pnpm run build         # Next production build
```

The suite does not require paid models or real account sign-in. Tests cover pure domain logic, native turn/session flows, delivery recovery, extraction/import, conversational practice, provider fixtures, rendering and stored-data compatibility. Some tests use filesystem/native-process or local fake-endpoint seams; “offline” is not a promise that every test is a pure function. Review a focused suite's setup before running it alongside a live app.

Golden data under `tests/fixtures/golden-data/` is copied into disposable roots and read through production paths. Keep intentional format changes and fixture expectations together; follow the fixture README rather than editing saved records to make a test pass.

Additional runtime gates are separate from ordinary model use:

- `node scripts/smoke-web-subscriptions.mjs` — after a build, with no dev server running; launches isolated Next start/dev checks with synthetic credentials and external traffic blocked. It briefly changes/restores a source mtime to exercise reload behavior.
- `node scripts/smoke-provider-runtime.mjs` — after a build; checks traced provider payload/runtime behavior with fixtures.
- Other `scripts/smoke-*.mjs` cover standalone/native renderers, compression, file paths and opening flows.

These checks prove the exercised fixture/runtime contracts, not real provider entitlements or the quality of model-authored lessons. For frontend failures, reproduce through the actual UI and inspect runtime requests/console/state rather than inferring success from a static render alone.

## Lineage

The teaching methodology grew from an Obsidian-based proof of concept. The harness began with Pi, moved to a standalone Next.js/AI SDK design, and now uses native Pi records, agents and events with its own browser projection. This repository is the hosted fork: accounts, Mongo, the AI Gateway, and Stripe. [Architecture](architecture.md) is the current reference; [the engine-swap document](pi-engine-swap.md) records an earlier transition, not today's wire contract. License and contributor acknowledgements remain in the [repository README](../README.md).
