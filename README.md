# MadeByYou

[![CI](https://github.com/Moshik520/madebyyou/actions/workflows/ci.yml/badge.svg)](https://github.com/Moshik520/madebyyou/actions/workflows/ci.yml)

**Live: [madebyyou.duckdns.org](https://madebyyou.duckdns.org)**

A print-on-demand store where you describe the design you want in a chat and
get it back on the product. Built as a full-stack project: React frontend,
Node/Express API, Postgres, and two AI models doing different jobs.

![Designer chat](docs/screenshots/designer.png)

## Features

- Chat-based designer. It opens by asking what the design is for and how you
  picture it, then offers three paths: create from scratch, upload your own
  picture, or text only. The agent asks only for what it is missing, and keeps
  a structured brief across the conversation, so "make it darker" still knows
  what it is talking about.
- Uploads are recognised as a person, an animal or a logo, and a transform is
  worded for what the picture is. A logo keeps its letters and shapes.
- A text editor: add text boxes, drag them anywhere, resize them, pick a colour
  and one of three fonts chosen for the design's purpose. Hebrew included.
- Upgrade offers. After a design is made, the agent looks at it and suggests
  three upgrades (a frame, an effect, a matching font). They never redraw the
  picture itself.
- Drag to move and resize the design on the product. No image is regenerated.
- Every change is a new version, so you can go back.
- Cart, orders and a sandbox payment flow. The same product with two different
  designs is two separate cart lines.
- Hebrew UI, right to left.

## The routing bit

The agent returns a capability, not a provider name, and the server maps it:

| Request | Capability | Calls a model? |
|---|---|---|
| "a geometric wolf logo in blue" | `TEXT_TO_IMAGE` | yes |
| "turn my photo into a wolf" | `IMAGE_TO_IMAGE` | yes |
| "use my logo, just put it on the mug" | `NONE` | no |

The third case is handled entirely by sharp, so it is free and instant. That
was the point of routing in the first place: not every request needs a model.

The agent also never writes the image prompt. It fills in a `DesignBrief`, and
plain code builds the prompt from it. That keeps prompts reproducible and means
swapping the image provider does not touch the agent.

## How a design gets made

```
"a geometric wolf in blue"
        |
        v  LLMProvider (Claude)
   DesignBrief { subject, style, colorPalette, placement, ... }
        |
        v  PromptBuilder (plain code, deterministic)
   "wolf, geometric low-poly, blue palette, transparent background, no text"
        |
        v  ImageGenProvider / ImageEditProvider / nothing
   artwork.png  (transparent, print resolution)
        |
        v  Compositor (sharp), plus the customer's text layers
   print.png    (artwork and text at print resolution, the shape of the print area)
        |
        v  Compositor (sharp)
   mockup.png   (the print file placed on the product photo)
        |
        v  StorageProvider -> Asset rows -> DesignVersion
```

Each version keeps three files: the artwork as the model made it, the print
file, and the mockup. The mockup is built from the print file, so what the
customer sees is exactly what gets printed. Moving the design or editing its
text re-renders only the print file and the mockup. No model call, no cost.

Text is never drawn by an image model, because image models misspell letters.
The API draws it with font files that ship in `apps/api/assets/fonts`, and the
web app loads the same files for its preview.

More detail in [docs/architecture.md](docs/architecture.md).

## Screenshots

| Catalog | Placement editor |
|---|---|
| ![Catalog](docs/screenshots/catalog.png) | ![Placement editor](docs/screenshots/placement.png) |

![Cart](docs/screenshots/cart.png)

## Tests

```
27 tests
├──  3  API tests, no browser involved
└── 24  browser tests across Chromium, Firefox and WebKit
```

```bash
cd apps/api && npm test            # unit tests
cd apps/web && npx playwright test # end to end
```

A few choices behind them:

Selectors go through roles and labels rather than CSS classes, so restyling
does not break tests. That also turns the suite into an accessibility check.
Adding `role="alert"` to the error banners was something the tests pushed for,
because there was no accessible way to find a message that had none.

Setup runs over the API, not the UI. The test for a failed login registers its
user with one HTTP call instead of driving the signup form. It is faster, and
more importantly the test can then only fail for its own reason.

The agent is stubbed. `POST /design-projects/:id/messages` is the only call
that would reach a model, so the designer test intercepts that one request and
returns a fixed turn. Project creation, the chat, the quick replies and the
rendering are all real. Model output is not deterministic and is not free, so
testing against it would buy flakiness and a bill.

An axe-core scan runs on every push. It found the original palette failing
WCAG AA: white text on `#56b6f7` measured 2.23:1 against a 4.5:1 minimum, which
is why the blue is darker now.

Tests run against a production build, not the dev server. The dev server
compiles per request and buckles under parallel workers. Switching also
surfaced a real bug: Vite writes its bundle to `/assets`, the same path the
proxy forwards to the API, so a built page loaded nothing at all.

The screenshots above are generated by the suite:

```bash
SCREENSHOTS=1 npx playwright test screenshots.spec --project=chromium
```

## Deployment

Live on a single EC2 instance in `eu-north-1`, running three containers behind
nginx:

```
        internet
       :80 / :443
            |
        [ nginx ]  TLS, static files, proxy
            |  :3000   docker network only
        [  api  ]
            |  :5432   docker network only
        [postgres]
```

Only nginx publishes a port. Postgres is unreachable from outside the host.
Certificates come from Let's Encrypt and renew on a timer, with nginx reloading
to pick them up.

```bash
git pull
docker compose -p madebyyou-prod --env-file .env.prod   -f docker-compose.prod.yml up -d --build
```

### Who gets the design chat

The chat calls paid models, so for now it is open only to accounts I approve.
Every new user starts with `aiAccess = false` and sees a short note instead of
the chat. The rest of the store works for everyone.

The flag is read from the database on every request instead of being carried
in the JWT. Tokens live for 7 days, and revoking access should not have to
wait for one to expire.

Approval sits behind two limits. Each approved account gets a daily cap on
messages and on generated images (`DAILY_MESSAGE_LIMIT`, `DAILY_IMAGE_LIMIT`,
counted over a rolling 24 hours, failed calls not counted), and each design
gets at most `UPGRADE_ROUNDS_PER_DESIGN` rounds of upgrade offers, three
images each. Both provider accounts also have a monthly spend limit as the
last line.

Approving and revoking an account on the server:

```bash
docker compose -p madebyyou-prod -f docker-compose.prod.yml exec postgres \
  psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" \
  -c "UPDATE users SET \"aiAccess\" = true WHERE email = 'someone@example.com';"
```

Set it back to `false` to revoke. It takes effect on the user's next request.

A few things containerising the app surfaced that local development never did:
`node:24-slim` ships no OpenSSL, which Prisma's migration engine needs; the
committed product images under `assets/` had to be copied into the image while
runtime uploads needed a volume; and Vite's default bundle path collided with
a route already proxied to the API.

## Stack

Backend: Node 24, TypeScript (strict, ESM), Express 5, Postgres 17, Prisma 7,
Zod, sharp, pino, Argon2id, JWT via jose.

Frontend: React 19, TypeScript, Vite, React Router 7, plain CSS with tokens.

AI: Claude runs the conversation. OpenAI `gpt-image-2.5-flare` generates and
edits images.

Tests: Playwright for end to end and API tests, Vitest for unit tests,
axe-core for accessibility. GitHub Actions runs all three on every push.

Infra: Docker Compose for Postgres. Files go to local disk behind a
`StorageProvider` interface, so S3 is a new implementation rather than a
rewrite.

## Running it

Node 24+ and Docker.

```bash
docker compose up -d

cd apps/api
cp .env.example .env
npm install
npx prisma migrate deploy
npx prisma db seed
npm run dev          # http://localhost:3000

cd ../web
npm install
npm run dev          # http://localhost:5173
```

Environment:

| Variable | Notes |
|---|---|
| `DATABASE_URL` | Postgres connection string |
| `JWT_SECRET` | 32+ chars |
| `LLM_PROVIDER` | `mock`, `agent-sdk` (local, uses your Claude Code login) or `anthropic` (Claude API, for the server) |
| `ANTHROPIC_API_KEY` | only needed when `LLM_PROVIDER=anthropic` |
| `LLM_MODEL` | defaults to `claude-opus-5-5` |
| `IMAGE_PROVIDER` | `mock` or `openai` |
| `OPENAI_API_KEY` | only needed when `IMAGE_PROVIDER=openai` |
| `IMAGE_QUALITY` | `low` to `max`. `low` is about $0.006 per image |
| `DAILY_MESSAGE_LIMIT` | real agent messages per approved user per 24 hours, default 40 |
| `DAILY_IMAGE_LIMIT` | real images per approved user per 24 hours, default 20 |
| `UPGRADE_ROUNDS_PER_DESIGN` | rounds of three upgrade previews per design, default 2 |

With both providers on `mock` the whole thing runs with no API keys. The mock
returns real transparent PNGs, so the pipeline still works end to end. The chat
itself is only open to accounts with `aiAccess` set, so approve your local
account first.

## Some decisions worth calling out

Written up with their trade-offs in [docs/adr](docs/adr):

- Money is `Decimal(10,2)` in Postgres and a decimal string over the wire.
  Floats never touch it.
- The agent returns structured output rather than calling a tool. One request
  per generation instead of two, and the server decides whether to act on it.
- Ownership is part of the query. User-scoped reads and writes filter by
  `userId` in the `WHERE` clause instead of checking after fetching.
- Uploads are decoded and re-encoded rather than inspected, which also drops
  EXIF including GPS.
- Cart lines use a computed `lineKey` because Postgres treats every NULL in a
  unique index as distinct, which breaks the obvious constraint.
- Model output is validated with Zod and retried once, the same way request
  bodies and env vars are validated.

## Known gaps

- Image generation is synchronous. A request blocks for 10 to 25 seconds.
  Moving it behind a queue with `202 Accepted` and polling is the next step.
- No moderation on uploaded images.
- One instance, no redundancy. Postgres runs in a container next to the app
  rather than on RDS, and files sit on a volume rather than S3. Both sit behind
  interfaces already, so moving them is a new implementation rather than a
  rewrite, but that work is not done.
