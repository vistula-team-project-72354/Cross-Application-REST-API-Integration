# Shared API Contract — Cross-Application REST API Integration

**Course:** Team Project – IT (Vistula)
**Team:** Kateryna Kalyna (`72354`) ↔ Denys Rybka (`71661`)
**Version:** 1.0
**Status:** proposal — needs confirmation from both sides before deployment

Both applications are marketplaces. Each one stores its **own** products in its
**own** database and shows the partner's products as "external supplier
products", fetched from the partner's REST API **by the backend**, never by the
browser and never from the partner's database.

This document defines only what crosses the boundary. Everything else —
language, framework, database, internal field names — is a private decision of
each side. Kateryna's app runs on Cloudflare Workers + D1 (JavaScript); Denys's
app runs on Java / Spring Boot. That difference is explicitly allowed by the
assignment and does not affect this contract.

---

## 1. Endpoints each application MUST expose

| Method | Path | Purpose | Used by partner |
|---|---|---|---|
| `GET` | `/api/products` | List own products | **yes — this is the integration endpoint** |
| `GET` | `/api/info` | Identify the application | **yes — used to label the source** |
| `GET` | `/api/products/{id}` | Single product | no |
| `POST` | `/api/products` | Create | no |
| `PUT` | `/api/products/{id}` | Update | no |
| `DELETE` | `/api/products/{id}` | Delete | no |

Only the two rows marked **yes** are part of the contract. The CRUD endpoints
are required by the assignment, but each side may shape them freely — the
partner never calls them.

---

## 2. `GET /api/products`

Returns a **JSON array** of products. No envelope, no wrapper object.

```
GET /api/products
Accept: application/json
```

```
200 OK
Content-Type: application/json
```

```json
[
  {
    "id": 1,
    "name": "Brake disc BD-320",
    "category": "Brakes",
    "price": 48.9,
    "currency": "EUR",
    "stock": 24,
    "description": "Ventilated front brake disc, 320 mm.",
    "supplierId": "72354",
    "supplierName": "Kate Market"
  },
  {
    "id": 2,
    "name": "Oil filter OF-11",
    "category": "Filters",
    "price": 7.5,
    "currency": "EUR",
    "stock": 140,
    "description": null,
    "supplierId": "72354",
    "supplierName": "Kate Market"
  }
]
```

An empty catalogue returns `200 OK` with `[]`, never `204` and never `404`.

### Field rules

| Field | Type | Required | Notes |
|---|---|---|---|
| `id` | number or string | yes | Unique inside the sending application. Do not assume it is numeric on the receiving side. |
| `name` | string, 1–120 chars | yes | |
| `category` | string or `null` | yes (may be `null`) | Free text. No shared vocabulary. |
| `price` | number | yes | Decimal, **not** a string. `48.9`, not `"48.9"`. Minor units are not used. |
| `currency` | string | yes | ISO 4217, 3 uppercase letters. We both use `EUR`. |
| `stock` | integer ≥ 0 | yes | |
| `description` | string or `null` | yes (may be `null`) | |
| `supplierId` | string | yes | The **sender's** student ID: `"72354"` or `"71661"`. |
| `supplierName` | string | yes | Human-readable application name, shown in the partner's UI. |

### Rules both sides follow

1. **Field names are exactly as above**, camelCase. `name`, not `title` or
   `productName`. `stock`, not `quantity` or `amount`.
2. **Extra fields are allowed.** A receiver ignores anything it does not know,
   so either side may add fields later without breaking the other.
3. **A missing required field makes the item invalid.** The receiver skips that
   single item and keeps the rest — it does not fail the whole response.
4. **`null` is allowed only where the table says so.** Never send `null` for
   `name`, `price`, `currency`, `stock`, `id`, `supplierId`, `supplierName`.
5. **Field order in JSON does not matter.** (Jackson in Spring Boot 4 sorts
   keys alphabetically; that is fine.)
6. **No pagination.** The catalogue is small. If a side ever needs paging it
   must stay backwards compatible: the plain array response has to keep working.

### Optional filter

`GET /api/products?name=<text>` — case-insensitive substring match on `name`.
Both sides implement it for their own UI. The partner integration does not use
it, so a side may ignore an unknown query parameter.

---

## 3. `GET /api/info`

Lets each side label the external section without hardcoding the partner's name.

```
200 OK
Content-Type: application/json
```

```json
{
  "studentId": "72354",
  "appName": "Kate Market",
  "version": "1.0.0",
  "technology": "Cloudflare Workers + D1 (JavaScript)",
  "partnerStudentId": "71661"
}
```

| Field | Type | Required |
|---|---|---|
| `studentId` | string | yes |
| `appName` | string | yes |
| `version` | string | yes |
| `technology` | string | no |
| `partnerStudentId` | string | no |

---

## 4. Errors

Error responses use one shape on both sides:

```json
{
  "status": 404,
  "error": "Not Found",
  "message": "Product 999 does not exist",
  "path": "/api/products/999"
}
```

| Situation | Status |
|---|---|
| Validation failed on create/update | `400` |
| Resource does not exist | `404` |
| Method not allowed on an existing path | `405` |
| Unhandled server error | `500` |

`GET /api/products` and `GET /api/info` must not return `4xx` under normal
operation. If a side returns `500` there, the partner treats it as "external
API unavailable" and falls back to cached data.

---

## 5. Availability and failure handling

The assignment requires each application to keep working when the partner is
down. Both sides implement the same three rules:

1. **Timeout on the outgoing call.** 5 seconds for connect + read, hard stop.
   A partner that is slow or asleep must never block our own page.
2. **Cache the last successful response.** Store it with a timestamp. When the
   live call fails, serve the cached copy and mark it as stale in the UI.
3. **Never let the failure reach the local section.** "Our products" always
   renders from the local database, regardless of the partner's state.

The UI shows the source state explicitly — three states, not two:

| State | Meaning |
|---|---|
| `live` | fetched from the partner just now |
| `cached` | partner unreachable, showing the last successful snapshot + its timestamp |
| `unavailable` | partner unreachable and no snapshot exists yet |

Both sides agree not to retry more than once per user request. No retry storms
against a sleeping free-tier instance.

---

## 6. Transport details

- **HTTPS only.** Both deployed apps are served over TLS with a valid
  certificate. No self-signed certificates, no plain `http://` in the
  integration.
- **No authentication.** The two integration endpoints are public and read-only.
  This is intentional: the examiner must be able to open them in a browser.
- **CORS.** Both sides send `Access-Control-Allow-Origin: *` on `/api/*` and
  answer `OPTIONS` with `204`. Not required for the backend-to-backend call,
  but it lets either side test the other's API from a browser console.
- **`User-Agent`** on the outgoing call identifies the caller, e.g.
  `kate-market/1.0 (student 72354)`.

---

## 7. Base URLs

Each side keeps the partner's base URL in configuration, not in source code, so
it can be changed without a code change.

| | Base URL | Configuration key |
|---|---|---|
| Kateryna (`72354`) | `https://<to-be-filled>` | `PARTNER_API_BASE_URL` (Worker variable) |
| Denys (`71661`) | `https://<to-be-filled>` | `partner.api.base-url` (Spring property) |

The partner URL is a **base**, without a trailing slash and without `/api`.
The caller appends `/api/products` and `/api/info` itself.

---

## 8. Checklist before submission

Both sides tick every line:

- [ ] `GET /api/products` returns `200` and a JSON array over HTTPS
- [ ] `GET /api/info` returns `200` with `studentId` and `appName`
- [ ] Every item has all required fields, `price` is a number, `currency` is `EUR`
- [ ] `supplierId` is the **sender's** own student ID
- [ ] Empty catalogue returns `[]`, not `204`/`404`
- [ ] CRUD works through the web interface
- [ ] The external section renders the partner's products and names the source
- [ ] Partner stopped → local section still works, external section says `cached` or `unavailable`
- [ ] Partner URL comes from configuration, not from a hardcoded string
- [ ] Both apps reachable on a public HTTPS address, not localhost

---

## 9. Changing this contract

Anything in sections 2–4 changes only by agreement of both sides, with the
version number at the top bumped. Adding a new **optional** field, or a new
endpoint the partner does not call, is not a contract change and needs no
agreement.
