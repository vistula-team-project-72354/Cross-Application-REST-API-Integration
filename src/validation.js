/**
 * Validation for incoming CRUD payloads (POST / PUT /api/products).
 *
 * Note on strictness: API-CONTRACT.md requires `price` and `stock` to be
 * numbers in *outgoing* data, and this app always sends numbers. On the way in
 * a numeric string is accepted and coerced, because HTML forms and hand-written
 * curl calls send strings and rejecting them buys nothing.
 */

const LIMITS = {
  nameMax: 120,
  categoryMax: 60,
  descriptionMax: 500,
  priceMax: 1_000_000,
  stockMax: 1_000_000,
};

function toNumber(raw) {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  if (typeof raw === 'string' && raw.trim() !== '') {
    const parsed = Number(raw.trim());
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function optionalText(raw, field, max, errors) {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== 'string') {
    errors.push({ field, message: `"${field}" must be a string or null` });
    return null;
  }
  const text = raw.trim();
  if (text === '') return null;
  if (text.length > max) {
    errors.push({ field, message: `"${field}" must be at most ${max} characters` });
    return null;
  }
  return text;
}

export function round2(value) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * @returns {{ok: boolean, value: object|null, errors: {field: string, message: string}[]}}
 */
export function validateProductPayload(body) {
  const errors = [];

  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    return {
      ok: false,
      value: null,
      errors: [{ field: 'body', message: 'Request body must be a JSON object' }],
    };
  }

  // name — required
  let name = null;
  if (typeof body.name !== 'string' || body.name.trim() === '') {
    errors.push({ field: 'name', message: '"name" is required and must be a non-empty string' });
  } else if (body.name.trim().length > LIMITS.nameMax) {
    errors.push({ field: 'name', message: `"name" must be at most ${LIMITS.nameMax} characters` });
  } else {
    name = body.name.trim();
  }

  // price — required
  let price = null;
  const rawPrice = toNumber(body.price);
  if (rawPrice === null) {
    errors.push({ field: 'price', message: '"price" is required and must be a number' });
  } else if (rawPrice < 0) {
    errors.push({ field: 'price', message: '"price" must not be negative' });
  } else if (rawPrice > LIMITS.priceMax) {
    errors.push({ field: 'price', message: `"price" must be at most ${LIMITS.priceMax}` });
  } else {
    price = round2(rawPrice);
  }

  // stock — optional, defaults to 0
  let stock = 0;
  if (body.stock !== undefined && body.stock !== null) {
    const rawStock = toNumber(body.stock);
    if (rawStock === null || !Number.isInteger(rawStock)) {
      errors.push({ field: 'stock', message: '"stock" must be an integer' });
    } else if (rawStock < 0) {
      errors.push({ field: 'stock', message: '"stock" must not be negative' });
    } else if (rawStock > LIMITS.stockMax) {
      errors.push({ field: 'stock', message: `"stock" must be at most ${LIMITS.stockMax}` });
    } else {
      stock = rawStock;
    }
  }

  // currency — optional, defaults to EUR
  let currency = 'EUR';
  if (body.currency !== undefined && body.currency !== null) {
    if (typeof body.currency !== 'string') {
      errors.push({ field: 'currency', message: '"currency" must be a string' });
    } else {
      const code = body.currency.trim().toUpperCase();
      if (!/^[A-Z]{3}$/.test(code)) {
        errors.push({
          field: 'currency',
          message: '"currency" must be a 3-letter ISO 4217 code, for example EUR',
        });
      } else {
        currency = code;
      }
    }
  }

  const category = optionalText(body.category, 'category', LIMITS.categoryMax, errors);
  const description = optionalText(body.description, 'description', LIMITS.descriptionMax, errors);

  if (errors.length > 0) return { ok: false, value: null, errors };

  return {
    ok: true,
    errors: [],
    value: { name, category, price, currency, stock, description },
  };
}
