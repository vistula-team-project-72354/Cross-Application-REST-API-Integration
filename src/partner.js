/**
 * Client for the partner application's REST API.
 *
 * Three rules from API-CONTRACT.md section 5:
 *   1. hard 5 s timeout on the outgoing call — a sleeping partner must never
 *      block our own page;
 *   2. the last successful response is kept as a snapshot and served when the
 *      partner is unreachable (the Cache API is a no-op on *.workers.dev, so
 *      the snapshot lives in D1);
 *   3. a partner failure never touches the local catalogue.
 *
 * One attempt per user request. No retries against a cold-starting instance.
 */

const TIMEOUT_MS = 5000;
const SNAPSHOT_SOURCE = 'partner-products';

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function toFiniteNumber(raw) {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  if (typeof raw === 'string' && raw.trim() !== '') {
    const parsed = Number(raw.trim());
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

async function fetchJson(url, env) {
  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'User-Agent': `kate-market/${env.APP_VERSION ?? '1.0.0'} (student ${env.STUDENT_ID ?? '72354'})`,
      },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) {
      throw new Error(`partner answered HTTP ${response.status} for ${new URL(url).pathname}`);
    }
    return await response.json();
  } catch (cause) {
    if (cause?.name === 'TimeoutError' || cause?.name === 'AbortError') {
      throw new Error(`partner did not answer within ${TIMEOUT_MS} ms`);
    }
    throw cause instanceof Error ? cause : new Error(String(cause));
  }
}

/**
 * Maps one partner item onto our contract shape.
 *
 * Only `id`, `name` and `price` are strictly required — without them the item
 * cannot be displayed, so it is skipped. Everything else gets a safe default
 * and a warning, so a small contract drift on the partner's side degrades the
 * data instead of emptying the whole section. Warnings are returned to the
 * caller rather than swallowed.
 */
function normalizeItem(item, index, warnings) {
  const at = `item ${index}`;

  if (!isObject(item)) {
    warnings.push(`${at}: not a JSON object`);
    return null;
  }

  const rawId = item.id;
  if (typeof rawId !== 'number' && typeof rawId !== 'string') {
    warnings.push(`${at}: missing or invalid "id"`);
    return null;
  }

  const name = typeof item.name === 'string' ? item.name.trim() : '';
  if (name === '') {
    warnings.push(`${at}: missing "name"`);
    return null;
  }

  const price = toFiniteNumber(item.price);
  if (price === null) {
    warnings.push(`${at} ("${name}"): missing or invalid "price"`);
    return null;
  }
  if (typeof item.price !== 'number') {
    warnings.push(`${at} ("${name}"): "price" should be a number, got ${typeof item.price}`);
  }

  let currency = typeof item.currency === 'string' ? item.currency.trim().toUpperCase() : '';
  if (!/^[A-Z]{3}$/.test(currency)) {
    warnings.push(`${at} ("${name}"): invalid "currency", defaulted to EUR`);
    currency = 'EUR';
  }

  let stock = toFiniteNumber(item.stock);
  if (stock === null || !Number.isInteger(stock) || stock < 0) {
    warnings.push(`${at} ("${name}"): missing or invalid "stock", defaulted to 0`);
    stock = 0;
  }

  const text = (raw) => (typeof raw === 'string' && raw.trim() !== '' ? raw.trim() : null);

  return {
    // Partner ids may be numbers or strings (contract section 2) — normalised to
    // strings so the front-end can use them as keys without surprises.
    id: String(rawId),
    name,
    category: text(item.category),
    price,
    currency,
    stock,
    description: text(item.description),
    supplierId:
      typeof item.supplierId === 'string' || typeof item.supplierId === 'number'
        ? String(item.supplierId)
        : null,
    supplierName: text(item.supplierName),
  };
}

function normalizeCatalogue(items) {
  const products = [];
  const warnings = [];
  let skipped = 0;

  items.forEach((item, index) => {
    const normalized = normalizeItem(item, index, warnings);
    if (normalized) products.push(normalized);
    else skipped += 1;
  });

  return { products, warnings: warnings.slice(0, 10), skipped };
}

function partnerLabel(env, info) {
  return {
    studentId: info?.studentId != null ? String(info.studentId) : (env.PARTNER_STUDENT_ID ?? null),
    appName:
      typeof info?.appName === 'string' && info.appName.trim() !== ''
        ? info.appName.trim()
        : (env.PARTNER_NAME ?? 'External supplier'),
    version: info?.version != null ? String(info.version) : null,
    technology: typeof info?.technology === 'string' ? info.technology : null,
  };
}

async function saveSnapshot(db, { products, partner, fetchedAt }) {
  try {
    await db
      .prepare(
        `INSERT INTO external_snapshot (source, payload, partner_info, fetched_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(source) DO UPDATE
            SET payload      = excluded.payload,
                partner_info = excluded.partner_info,
                fetched_at   = excluded.fetched_at`,
      )
      .bind(
        SNAPSHOT_SOURCE,
        JSON.stringify(products),
        partner ? JSON.stringify(partner) : null,
        fetchedAt,
      )
      .run();
  } catch (error) {
    // Best effort: a failed cache write must not fail a successful request.
    // Visible in `wrangler tail`.
    console.error('external_snapshot write failed:', error);
  }
}

async function readSnapshot(db) {
  try {
    const row = await db
      .prepare('SELECT payload, partner_info, fetched_at AS fetchedAt FROM external_snapshot WHERE source = ?')
      .bind(SNAPSHOT_SOURCE)
      .first();
    if (!row) return null;

    const products = JSON.parse(row.payload);
    if (!Array.isArray(products)) return null;

    return {
      products,
      partner: row.partner_info ? JSON.parse(row.partner_info) : null,
      fetchedAt: row.fetchedAt,
    };
  } catch (error) {
    console.error('external_snapshot read failed:', error);
    return null;
  }
}

/**
 * @returns {Promise<{
 *   state: 'live'|'cached'|'unavailable',
 *   products: object[],
 *   partner: object,
 *   fetchedAt: string|null,
 *   error: string|null,
 *   warnings: string[],
 *   skipped: number
 * }>}
 */
export async function getExternalCatalogue(env) {
  const base = String(env.PARTNER_API_BASE_URL ?? '').trim().replace(/\/+$/, '');

  if (base === '') {
    return {
      state: 'unavailable',
      products: [],
      partner: partnerLabel(env, null),
      fetchedAt: null,
      error: 'PARTNER_API_BASE_URL is not configured yet',
      warnings: [],
      skipped: 0,
    };
  }

  // /api/info is a nice-to-have label, so it runs alongside and its failure is
  // not fatal.
  const [catalogue, info] = await Promise.allSettled([
    fetchJson(`${base}/api/products`, env),
    fetchJson(`${base}/api/info`, env),
  ]);

  const partnerInfo = info.status === 'fulfilled' && isObject(info.value) ? info.value : null;

  if (catalogue.status === 'fulfilled' && Array.isArray(catalogue.value)) {
    const { products, warnings, skipped } = normalizeCatalogue(catalogue.value);
    const fetchedAt = new Date().toISOString();
    await saveSnapshot(env.DB, { products, partner: partnerInfo, fetchedAt });
    return {
      state: 'live',
      products,
      partner: partnerLabel(env, partnerInfo),
      fetchedAt,
      error: null,
      warnings,
      skipped,
    };
  }

  const reason =
    catalogue.status === 'rejected'
      ? String(catalogue.reason?.message ?? catalogue.reason)
      : 'partner returned a payload that is not a JSON array';

  const snapshot = await readSnapshot(env.DB);
  if (snapshot) {
    return {
      state: 'cached',
      products: snapshot.products,
      partner: partnerLabel(env, snapshot.partner ?? partnerInfo),
      fetchedAt: snapshot.fetchedAt,
      error: reason,
      warnings: [],
      skipped: 0,
    };
  }

  return {
    state: 'unavailable',
    products: [],
    partner: partnerLabel(env, partnerInfo),
    fetchedAt: null,
    error: reason,
    warnings: [],
    skipped: 0,
  };
}
