import { SELF, env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';

import { ensureSeeded } from '../src/seed.js';

const BASE = 'https://kate-market.test';

// vitest-pool-workers isolates storage per test, so each test starts from the
// bare migrated schema. The demo catalogue is inserted lazily by the request
// handler, which means that rollback removes it too — seed explicitly instead
// of relying on a previous test having triggered it.
beforeEach(async () => {
  await ensureSeeded(env.DB);
});

const REQUIRED_FIELDS = [
  'id',
  'name',
  'category',
  'price',
  'currency',
  'stock',
  'description',
  'supplierId',
  'supplierName',
];

async function get(path) {
  const response = await SELF.fetch(`${BASE}${path}`);
  return { response, body: await response.json().catch(() => null) };
}

async function send(method, path, payload) {
  const response = await SELF.fetch(`${BASE}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const body = response.status === 204 ? null : await response.json().catch(() => null);
  return { response, body };
}

describe('GET /api/products', () => {
  it('returns the seeded catalogue as a plain JSON array', async () => {
    const { response, body } = await get('/api/products');

    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toContain('application/json');
    expect(Array.isArray(body)).toBe(true);
    expect(body.length).toBe(8);
  });

  it('sends every field required by the contract, with the right types', async () => {
    const { body } = await get('/api/products');

    for (const product of body) {
      for (const field of REQUIRED_FIELDS) {
        expect(product, `field ${field}`).toHaveProperty(field);
      }
      expect(typeof product.name).toBe('string');
      expect(typeof product.price).toBe('number');
      expect(Number.isInteger(product.stock)).toBe(true);
      expect(product.currency).toMatch(/^[A-Z]{3}$/);
      // supplierId must be our own student id, not the partner's
      expect(product.supplierId).toBe('72354');
      expect(product.supplierName).toBe('Kate Market');
    }
  });

  it('exposes CORS so the partner can call the API from a browser', async () => {
    const { response } = await get('/api/products');
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*');
  });

  it('filters by name, case-insensitively', async () => {
    const { response, body } = await get('/api/products?name=BRAKE');

    expect(response.status).toBe(200);
    expect(body.length).toBe(2);
    for (const product of body) {
      expect(product.name.toLowerCase()).toContain('brake');
    }
  });

  it('filters by category', async () => {
    const { body } = await get('/api/products?category=filters');
    expect(body.length).toBe(2);
    expect(body.every((product) => product.category === 'Filters')).toBe(true);
  });

  it('returns an empty array, not 204 or 404, when nothing matches', async () => {
    const { response, body } = await get('/api/products?name=no-such-product-xyz');
    expect(response.status).toBe(200);
    expect(body).toEqual([]);
  });

  it('re-seeds the catalogue when the table has been emptied', async () => {
    await env.DB.prepare('DELETE FROM products').run();

    const { response, body } = await get('/api/products');
    expect(response.status).toBe(200);
    expect(body.length).toBe(8);
  });
});

describe('GET /api/products/{id}', () => {
  it('returns one product', async () => {
    const { response, body } = await get('/api/products/3');
    expect(response.status).toBe(200);
    expect(body.id).toBe(3);
    expect(body.name).toBe('Oil filter OF-11');
  });

  it('returns a contract-shaped 404 for a missing id', async () => {
    const { response, body } = await get('/api/products/9999');
    expect(response.status).toBe(404);
    expect(body).toMatchObject({
      status: 404,
      error: 'Not Found',
      path: '/api/products/9999',
    });
    expect(typeof body.message).toBe('string');
  });

  it('rejects a non-numeric id with 400', async () => {
    const { response, body } = await get('/api/products/abc');
    expect(response.status).toBe(400);
    expect(body.status).toBe(400);
  });
});

describe('POST /api/products', () => {
  it('creates a product and answers 201 with a Location header', async () => {
    const { response, body } = await send('POST', '/api/products', {
      name: 'Wiper blade WB-24',
      category: 'Electrics',
      price: 11.49,
      stock: 42,
      description: 'Flat wiper blade, 600 mm.',
    });

    expect(response.status).toBe(201);
    expect(response.headers.get('Location')).toBe(`/api/products/${body.id}`);
    expect(body).toMatchObject({
      name: 'Wiper blade WB-24',
      category: 'Electrics',
      price: 11.49,
      currency: 'EUR',
      stock: 42,
      supplierId: '72354',
    });

    const { body: list } = await get('/api/products');
    expect(list.length).toBe(9);
  });

  it('defaults currency to EUR and stock to 0', async () => {
    const { body } = await send('POST', '/api/products', { name: 'Minimal item', price: 1 });
    expect(body.currency).toBe('EUR');
    expect(body.stock).toBe(0);
    expect(body.category).toBeNull();
    expect(body.description).toBeNull();
  });

  it('accepts a numeric string for price and stock', async () => {
    const { response, body } = await send('POST', '/api/products', {
      name: 'From an HTML form',
      price: '24.50',
      stock: '7',
    });
    expect(response.status).toBe(201);
    expect(body.price).toBe(24.5);
    expect(body.stock).toBe(7);
  });

  it('rounds the price to two decimals', async () => {
    const { body } = await send('POST', '/api/products', { name: 'Rounding', price: 10.129 });
    expect(body.price).toBe(10.13);
  });

  it('rejects a payload without a name and lists the failing fields', async () => {
    const { response, body } = await send('POST', '/api/products', { price: 10 });

    expect(response.status).toBe(400);
    expect(body.status).toBe(400);
    expect(body.details.map((detail) => detail.field)).toContain('name');
  });

  it('rejects a negative price', async () => {
    const { response, body } = await send('POST', '/api/products', { name: 'Bad', price: -5 });
    expect(response.status).toBe(400);
    expect(body.details.map((detail) => detail.field)).toContain('price');
  });

  it('rejects a currency that is not a 3-letter code', async () => {
    const { response } = await send('POST', '/api/products', {
      name: 'Bad currency',
      price: 5,
      currency: 'euro',
    });
    expect(response.status).toBe(400);
  });

  it('rejects a body that is not valid JSON', async () => {
    const response = await SELF.fetch(`${BASE}/api/products`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{not json',
    });
    expect(response.status).toBe(400);
  });
});

describe('PUT /api/products/{id}', () => {
  it('updates an existing product', async () => {
    const { response, body } = await send('PUT', '/api/products/3', {
      name: 'Oil filter OF-11 (updated)',
      category: 'Filters',
      price: 8.25,
      stock: 150,
      description: 'Updated description.',
    });

    expect(response.status).toBe(200);
    expect(body).toMatchObject({
      id: 3,
      name: 'Oil filter OF-11 (updated)',
      price: 8.25,
      stock: 150,
    });

    const { body: reloaded } = await get('/api/products/3');
    expect(reloaded.name).toBe('Oil filter OF-11 (updated)');
    expect(reloaded.updatedAt).not.toBe(reloaded.createdAt);
  });

  it('returns 404 for a product that does not exist', async () => {
    const { response } = await send('PUT', '/api/products/9999', { name: 'Ghost', price: 1 });
    expect(response.status).toBe(404);
  });

  it('validates the payload', async () => {
    const { response } = await send('PUT', '/api/products/3', { name: '', price: 1 });
    expect(response.status).toBe(400);
  });
});

describe('DELETE /api/products/{id}', () => {
  it('deletes a product and answers 204 with no body', async () => {
    const response = await SELF.fetch(`${BASE}/api/products/5`, { method: 'DELETE' });
    expect(response.status).toBe(204);
    expect(await response.text()).toBe('');

    const { response: after } = await get('/api/products/5');
    expect(after.status).toBe(404);
  });

  it('returns 404 when the product is already gone', async () => {
    const response = await SELF.fetch(`${BASE}/api/products/9999`, { method: 'DELETE' });
    expect(response.status).toBe(404);
  });
});

describe('GET /api/products/statistics', () => {
  it('is matched before the {id} route and returns aggregates', async () => {
    const { response, body } = await get('/api/products/statistics');

    expect(response.status).toBe(200);
    expect(body.count).toBe(8);
    expect(body.studentId).toBe('72354');
    expect(body.averagePrice).toBeGreaterThan(0);
    expect(body.minPrice).toBeLessThanOrEqual(body.maxPrice);
    expect(Array.isArray(body.byCategory)).toBe(true);

    const totalByCategory = body.byCategory.reduce((sum, row) => sum + row.count, 0);
    expect(totalByCategory).toBe(body.count);
  });
});

describe('GET /api/info', () => {
  it('identifies the application for the partner', async () => {
    const { response, body } = await get('/api/info');

    expect(response.status).toBe(200);
    expect(body).toMatchObject({
      studentId: '72354',
      appName: 'Kate Market',
      partnerStudentId: '71661',
      contractVersion: '1.0',
    });
    expect(typeof body.version).toBe('string');
  });
});

describe('routing and method handling', () => {
  it('answers OPTIONS preflight with 204 and CORS headers', async () => {
    const response = await SELF.fetch(`${BASE}/api/products`, { method: 'OPTIONS' });
    expect(response.status).toBe(204);
    expect(response.headers.get('Access-Control-Allow-Methods')).toContain('DELETE');
  });

  it('returns 405 for a method the collection does not support', async () => {
    const response = await SELF.fetch(`${BASE}/api/products`, { method: 'PATCH' });
    expect(response.status).toBe(405);
  });

  it('returns 404 for an unknown API route', async () => {
    const { response, body } = await get('/api/nope');
    expect(response.status).toBe(404);
    expect(body.path).toBe('/api/nope');
  });

  it('ignores a trailing slash', async () => {
    const { response } = await get('/api/products/');
    expect(response.status).toBe(200);
  });

  it('answers /api/health', async () => {
    const { response, body } = await get('/api/health');
    expect(response.status).toBe(200);
    expect(body.status).toBe('ok');
  });
});
