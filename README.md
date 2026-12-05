# Kate Market — Cross-Application REST API Integration

Practical assignment for **Team Project – IT**, Vistula University.

| | |
|---|---|
| **Student ID** | **72354** — Kateryna Kalyna |
| **Partner's student ID** | **71661** — Denys Rybka |
| **This application (deployed)** | https://kate-market-72354.kalyna-kateryna-72354.workers.dev |
| **Partner's application (deployed)** | <!-- TODO: paste the partner's URL --> |
| **Partner's GitHub repository** | <!-- TODO: paste the partner's repository URL --> |
| **Shared API contract** | [API-CONTRACT.md](API-CONTRACT.md) |

---

## 1. What this application does

Kate Market is a small marketplace for car parts. It shows two clearly separated
catalogues on one page:

- **Our products** — stored in this application's own database, fully editable
  through the web interface (create, read, update, delete).
- **External supplier products** — the partner application's catalogue,
  retrieved by **this application's backend** from the partner's REST API and
  rendered in a visually distinct section, labelled with the supplier's name and
  student ID.

The two applications are completely independent. Each one owns its data, its
database and its deployment; they only exchange JSON over HTTPS. Neither can
reach the other's database.

The integration is bidirectional: this application consumes the partner's
`GET /api/products`, and the partner's application consumes the one exposed
here.

### Behaviour when the partner API is down

Required by the assignment and implemented in [`src/partner.js`](src/partner.js):

| Situation | What the user sees |
|---|---|
| Partner answers | badge **live**, products from the partner API |
| Partner is unreachable, a previous answer is stored | badge **cached**, the last successful snapshot plus "retrieved N minutes ago" |
| Partner is unreachable and nothing is stored yet | badge **unavailable**, an explanation |

In all three cases the local catalogue and all CRUD operations keep working.
The outgoing call has a hard **5-second timeout** and is never retried, so a
sleeping or slow partner cannot block this page.

---

## 2. Architecture

![Architecture: two independent applications with their own databases, exchanging data over REST APIs](doc/architecture.svg)

| Layer | Technology | Why |
|---|---|---|
| Web interface | plain HTML / CSS / JavaScript, served by Workers Static Assets | no build step, mobile-first, no framework needed |
| Backend / REST API | Cloudflare Workers (JavaScript) | no cold start and no idle sleep on the free plan, which the assignment's "must stay operational" requirement needs |
| Database | Cloudflare D1 (SQLite) | the application's own managed relational database |
| Tests | Vitest + `@cloudflare/vitest-pool-workers` | tests run against the real Workers runtime and a real local D1 |

The assignment recommends Java. Java was used in the previous assignment of this
course, but no free hosting keeps a JVM application awake continuously — free
tiers sleep after 15 minutes and cold-start in 30–60 seconds, which would break
the partner's integration. The assignment explicitly allows other technologies
and explicitly allows the two applications to use different ones, so this
application runs on Workers while the partner's runs on Spring Boot.

### Project layout

```
src/
  index.js        Worker entry point and router
  products.js     all SQL for the products table
  partner.js      partner API client: timeout, normalisation, snapshot fallback
  validation.js   payload validation for POST / PUT
  seed.js         demo catalogue
  http.js         JSON responses, CORS, the shared error shape
public/
  index.html      the web interface
  styles.css
  app.js          renders both sections, talks only to this app's own backend
migrations/
  0001_init.sql   products + external_snapshot
test/             41 tests
tools/
  partner-stub.mjs  local stand-in for the partner app
doc/
  architecture.svg
```

---

## 3. REST API

Base URL: the deployed application's origin. All responses are
`application/json; charset=utf-8` and carry `Access-Control-Allow-Origin: *`.

### `GET /api/products`

The catalogue. **This is the endpoint the partner application consumes.**
Optional filters: `?name=<substring>` (case-insensitive), `?category=<exact>`.

```bash
curl https://kate-market-72354.kalyna-kateryna-72354.workers.dev/api/products
```

```json
[
  {
    "id": 1,
    "name": "Brake disc BD-320 ventilated",
    "category": "Brakes",
    "price": 48.9,
    "currency": "EUR",
    "stock": 24,
    "description": "Front ventilated brake disc, 320 mm, for mid-size passenger cars.",
    "supplierId": "72354",
    "supplierName": "Kate Market",
    "createdAt": "2026-12-05T20:07:21.877Z",
    "updatedAt": "2026-12-05T20:07:21.877Z"
  }
]
```

An empty result is `200` with `[]` — never `204`, never `404`.

### `GET /api/products/{id}`

```bash
curl https://kate-market-72354.kalyna-kateryna-72354.workers.dev/api/products/1
```

`200` with one product, or `404`:

```json
{
  "status": 404,
  "error": "Not Found",
  "message": "Product 9999 does not exist",
  "path": "/api/products/9999"
}
```

### `POST /api/products`

`name` and `price` are required; `currency` defaults to `EUR`, `stock` to `0`.
Numeric strings are accepted and coerced, so an HTML form works unchanged.

```bash
curl -X POST https://kate-market-72354.kalyna-kateryna-72354.workers.dev/api/products \
  -H "Content-Type: application/json" \
  -d '{"name":"Wiper blade WB-24","category":"Electrics","price":11.49,"stock":42}'
```

`201 Created`, with `Location: /api/products/9`:

```json
{
  "id": 9,
  "name": "Wiper blade WB-24",
  "category": "Electrics",
  "price": 11.49,
  "currency": "EUR",
  "stock": 42,
  "description": null,
  "supplierId": "72354",
  "supplierName": "Kate Market",
  "createdAt": "2026-12-05T20:07:43.303Z",
  "updatedAt": "2026-12-05T20:07:43.303Z"
}
```

Invalid payloads get `400` with the failing fields listed:

```json
{
  "status": 400,
  "error": "Bad Request",
  "message": "Product payload is invalid",
  "path": "/api/products",
  "details": [
    { "field": "name",  "message": "\"name\" is required and must be a non-empty string" },
    { "field": "price", "message": "\"price\" must not be negative" }
  ]
}
```

### `PUT /api/products/{id}`

Full replacement of a product. `200` with the updated object, or `404`.

```bash
curl -X PUT https://kate-market-72354.kalyna-kateryna-72354.workers.dev/api/products/9 \
  -H "Content-Type: application/json" \
  -d '{"name":"Wiper blade WB-24 (pair)","category":"Electrics","price":19.9,"stock":40}'
```

### `DELETE /api/products/{id}`

`204 No Content` with an empty body, or `404` if it is already gone.

```bash
curl -i -X DELETE https://kate-market-72354.kalyna-kateryna-72354.workers.dev/api/products/9
```

### `GET /api/products/statistics`

```json
{
  "studentId": "72354",
  "appName": "Kate Market",
  "count": 8,
  "totalStock": 548,
  "averagePrice": 52.51,
  "minPrice": 7.5,
  "maxPrice": 129,
  "inventoryValue": 11140.8,
  "currency": "EUR",
  "byCategory": [
    { "category": "Brakes",     "count": 2 },
    { "category": "Engine",     "count": 2 },
    { "category": "Filters",    "count": 2 },
    { "category": "Electrics",  "count": 1 },
    { "category": "Suspension", "count": 1 }
  ],
  "generatedAt": "2026-12-05T20:11:48.356Z"
}
```

### `GET /api/info`

Identity of the application. The partner uses it to label the external section.

```json
{
  "studentId": "72354",
  "appName": "Kate Market",
  "version": "1.0.0",
  "technology": "Cloudflare Workers + D1 (JavaScript)",
  "partnerStudentId": "71661",
  "partnerApiConfigured": true,
  "contractVersion": "1.0"
}
```

### `GET /api/external/products`

The partner's catalogue **as this backend sees it** — the integration endpoint,
exposed so the integration can be inspected without opening the web page.

```json
{
  "source": "partner-api",
  "state": "live",
  "partner": {
    "studentId": "71661",
    "appName": "Partner application",
    "version": "1.0.0",
    "technology": "Java / Spring Boot"
  },
  "fetchedAt": "2026-12-05T20:07:43.031Z",
  "count": 3,
  "skipped": 0,
  "warnings": [],
  "error": null,
  "products": [
    {
      "id": "101",
      "name": "Clutch kit CK-7",
      "category": "Transmission",
      "price": 210,
      "currency": "EUR",
      "stock": 5,
      "description": "Clutch disc, pressure plate and release bearing.",
      "supplierId": "71661",
      "supplierName": "Partner application"
    }
  ]
}
```

With the partner down, the same endpoint still answers `200`:

```json
{
  "source": "partner-api",
  "state": "cached",
  "fetchedAt": "2026-12-05T20:07:43.031Z",
  "count": 3,
  "error": "partner answered HTTP 503 for /api/products",
  "products": [ "…the last successful snapshot…" ]
}
```

`warnings` reports contract drift that was repaired rather than hidden — for
example a `currency` that was not a 3-letter code. `skipped` counts items that
could not be displayed at all (no `id`, `name` or `price`).

### `GET /api/health`

```json
{ "status": "ok", "time": "2026-12-05T20:07:20.004Z" }
```

### Status codes

| Code | When |
|---|---|
| `200` | successful read or update |
| `201` | product created (with `Location`) |
| `204` | product deleted, or `OPTIONS` preflight |
| `400` | invalid JSON body, failed validation, or a non-numeric id |
| `404` | no such product, or no such API route |
| `405` | method not supported on an existing path |
| `500` | unhandled server error |

---

## 4. Running locally

Requires **Node.js 20+** (developed on 24.19) and npm. No Java, no Docker, no
database server to install — D1 runs locally as a SQLite file.

```bash
git clone <this repository>
cd <this repository>
npm install
npx wrangler d1 migrations apply kate-market --local
npm run dev
```

The app is then on <http://localhost:8787>.

### Developing against the partner

The partner application is deployed separately and may be down. A local stand-in
answers the two endpoints of the contract:

```bash
node tools/partner-stub.mjs            # healthy partner on :8788
node tools/partner-stub.mjs --fail     # always 503, to demonstrate the fallback
node tools/partner-stub.mjs --slow     # answers after 8 s, to trip the 5 s timeout
```

Point the Worker at it by copying `.dev.vars.example` to `.dev.vars`:

```
PARTNER_API_BASE_URL = "http://localhost:8788"
```

`.dev.vars` is git-ignored and overrides `wrangler.jsonc` during `wrangler dev`.

### Tests

```bash
npm test
```

41 tests run against the real Workers runtime with a real local D1: CRUD,
validation, status codes, routing, the partner client's normalisation, and all
three fallback states.

---

## 5. Deploying

```bash
npx wrangler login                 # opens the browser, one time
npm run db:create                  # prints the database_id
```

Paste the printed `database_id` into `wrangler.jsonc` (replacing
`REPLACE_WITH_DATABASE_ID`), then:

```bash
npm run db:migrate:remote
npm run deploy
```

Wrangler prints the public URL. For this deployment it is `https://kate-market-72354.kalyna-kateryna-72354.workers.dev`.

A few things worth knowing before the first deploy:

- **Wrangler picks the account silently when the login can see only one.** A
  Cloudflare OAuth token is granted per account, not per user, so a token
  issued earlier for a different account will deploy there without asking.
  `account_id` is therefore pinned in `wrangler.jsonc`. To switch accounts run
  `wrangler logout`, then `wrangler login`, and select the right account on the
  consent screen.
- **A `workers.dev` subdomain is unique across all of Cloudflare and is chosen
  once per account.** On the first deploy Wrangler tries to register the
  Worker's own name as the subdomain; if that name is already taken anywhere on
  Cloudflare the deploy fails, and the subdomain has to be registered by hand in
  the dashboard under Workers & Pages. Wrangler has no command for this.
- A freshly registered subdomain needs two to three minutes before its TLS
  certificate is issued. Until then the address resolves in DNS but the
  handshake fails. This is normal; wait and retry.

Finally, set the partner's base URL in the `vars` block of `wrangler.jsonc` —
no trailing slash, no `/api` suffix — and deploy again:

```jsonc
"PARTNER_API_BASE_URL": "https://<the partner's host>"
```

### Why this host

The assignment requires both applications and their REST APIs to stay reachable
from the submission date until the grade is awarded. Workers do not sleep and
have no cold start, so no keep-alive ping is needed. The free plan covers
100,000 requests/day and D1 covers 5 GB of storage, far above what this
application uses.

---

## 6. Screenshots

All screenshots below are taken from the deployed application at
`https://kate-market-72354.kalyna-kateryna-72354.workers.dev`, not from
localhost.

**Own catalogue, served from this application's own D1 database.**

![Own catalogue](doc/00-local-catalogue.jpg)

**Creating a product through the web interface.**

![Create a product](doc/03-crud-create.jpg)

**External section while the partner API cannot be reached.** The source line
names the partner and states that the data is fetched by this application's
backend. The own catalogue above keeps working — this is the fallback the
assignment requires.

![External section unavailable](doc/06-external-unavailable.jpg)

**`GET /api/products` — this application's REST API in the browser.** Every
item carries `supplierId: "72354"`, so the origin of the data stays visible.

![GET /api/products](doc/04-api-products.jpg)

Three more screenshots are added once the partner's application is deployed and
`PARTNER_API_BASE_URL` is set:

| | |
|---|---|
| Both sections with the partner online | `doc/01-both-sections-live.jpg` |
| External section served from the cached snapshot after the partner goes down | `doc/02-external-cached.jpg` |
| `GET /api/external/products` with live partner data | `doc/05-api-external.jpg` |

---

## 7. Notes

- **The browser never calls the partner.** All external data is fetched by the
  Worker, as the assignment requires. The front-end only talks to
  `/api/external/products` on this app's own origin.
- **Untrusted text is never injected as HTML.** Product names and descriptions
  from the partner are rendered with `textContent`, so a malicious name cannot
  inject markup.
- **The write endpoints are public and unauthenticated** so that the examiner
  can test `POST`/`PUT`/`DELETE` without credentials. To keep the application
  demonstrable, the demo catalogue is re-inserted automatically if the products
  table is ever emptied completely. Deleting a single product does not trigger
  this.
- **Windows path length:** if `wrangler d1 … --local` fails with
  `internal error`, the project path is probably too long — the local D1 file
  path exceeds the 260-character limit. Move the checkout closer to the drive
  root (for example `C:\kate-market`) or pass
  `--persist-to C:\wstate`.
