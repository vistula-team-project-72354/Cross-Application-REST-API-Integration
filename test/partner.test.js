import { SELF, env, fetchMock } from 'cloudflare:test';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { getExternalCatalogue } from '../src/partner.js';

const BASE = 'https://kate-market.test';
const PARTNER = 'https://partner.example';

const PARTNER_PRODUCTS = [
  {
    id: 101,
    name: 'Clutch kit CK-7',
    category: 'Transmission',
    price: 210.0,
    currency: 'EUR',
    stock: 5,
    description: 'Clutch disc, pressure plate and release bearing.',
    supplierId: '71661',
    supplierName: "Denys's supplier app",
  },
  {
    id: 102,
    name: 'Radiator RD-19',
    category: 'Cooling',
    price: 142.75,
    currency: 'EUR',
    stock: 3,
    description: null,
    supplierId: '71661',
    supplierName: "Denys's supplier app",
  },
];

const PARTNER_INFO = {
  studentId: '71661',
  appName: "Denys's supplier app",
  version: '1.0.0',
  technology: 'Java / Spring Boot',
};

beforeAll(() => {
  fetchMock.activate();
  fetchMock.disableNetConnect();
});

afterEach(() => {
  fetchMock.assertNoPendingInterceptors();
});

function interceptProducts(reply) {
  const interceptor = fetchMock.get(PARTNER).intercept({ path: '/api/products', method: 'GET' });
  reply(interceptor);
}

function interceptInfo(reply) {
  const interceptor = fetchMock.get(PARTNER).intercept({ path: '/api/info', method: 'GET' });
  reply(interceptor);
}

async function external() {
  const response = await SELF.fetch(`${BASE}/api/external/products`);
  return { response, body: await response.json() };
}

describe('GET /api/external/products — partner reachable', () => {
  it('reports state "live" and maps the partner catalogue', async () => {
    interceptProducts((i) => i.reply(200, PARTNER_PRODUCTS));
    interceptInfo((i) => i.reply(200, PARTNER_INFO));

    const { response, body } = await external();

    expect(response.status).toBe(200);
    expect(body.state).toBe('live');
    expect(body.source).toBe('partner-api');
    expect(body.count).toBe(2);
    expect(body.skipped).toBe(0);
    expect(body.error).toBeNull();
    expect(body.products[0]).toMatchObject({
      id: '101',
      name: 'Clutch kit CK-7',
      price: 210,
      currency: 'EUR',
      stock: 5,
    });
  });

  it('labels the source from the partner /api/info response', async () => {
    interceptProducts((i) => i.reply(200, PARTNER_PRODUCTS));
    interceptInfo((i) => i.reply(200, PARTNER_INFO));

    const { body } = await external();

    expect(body.partner).toMatchObject({
      studentId: '71661',
      appName: "Denys's supplier app",
      technology: 'Java / Spring Boot',
    });
  });

  it('still serves the catalogue when only /api/info fails', async () => {
    interceptProducts((i) => i.reply(200, PARTNER_PRODUCTS));
    interceptInfo((i) => i.reply(500, { status: 500 }));

    const { body } = await external();

    expect(body.state).toBe('live');
    expect(body.count).toBe(2);
    // falls back to the configured label
    expect(body.partner.studentId).toBe('71661');
  });

  it('accepts an empty catalogue as a valid live response', async () => {
    interceptProducts((i) => i.reply(200, []));
    interceptInfo((i) => i.reply(200, PARTNER_INFO));

    const { body } = await external();

    expect(body.state).toBe('live');
    expect(body.count).toBe(0);
    expect(body.products).toEqual([]);
  });
});

describe('GET /api/external/products — contract drift', () => {
  it('skips items without id, name or price and counts them', async () => {
    interceptProducts((i) =>
      i.reply(200, [
        PARTNER_PRODUCTS[0],
        { name: 'No id', price: 10 },
        { id: 3, price: 10 },
        { id: 4, name: 'No price' },
        'not an object',
      ]),
    );
    interceptInfo((i) => i.reply(200, PARTNER_INFO));

    const { body } = await external();

    expect(body.state).toBe('live');
    expect(body.count).toBe(1);
    expect(body.skipped).toBe(4);
    expect(body.warnings.length).toBeGreaterThan(0);
  });

  it('repairs a lowercase currency and a missing stock instead of dropping the item', async () => {
    interceptProducts((i) =>
      i.reply(200, [{ id: 'abc-1', name: 'Lenient item', price: '19.99', currency: 'eur' }]),
    );
    interceptInfo((i) => i.reply(200, PARTNER_INFO));

    const { body } = await external();

    expect(body.count).toBe(1);
    expect(body.skipped).toBe(0);
    expect(body.products[0]).toMatchObject({
      id: 'abc-1',
      price: 19.99,
      currency: 'EUR',
      stock: 0,
    });
    expect(body.warnings.join(' ')).toContain('stock');
  });

  it('treats a non-array payload as a failure', async () => {
    interceptProducts((i) => i.reply(200, { products: PARTNER_PRODUCTS }));
    interceptInfo((i) => i.reply(200, PARTNER_INFO));

    const { body } = await external();

    expect(body.state).toBe('unavailable');
    expect(body.error).toContain('not a JSON array');
  });
});

describe('GET /api/external/products — partner unavailable', () => {
  it('serves the last successful snapshot and reports state "cached"', async () => {
    // first call succeeds and stores the snapshot
    interceptProducts((i) => i.reply(200, PARTNER_PRODUCTS));
    interceptInfo((i) => i.reply(200, PARTNER_INFO));
    const { body: live } = await external();
    expect(live.state).toBe('live');

    // second call: partner is down
    interceptProducts((i) => i.reply(503, { status: 503 }));
    interceptInfo((i) => i.reply(503, { status: 503 }));
    const { response, body: cached } = await external();

    expect(response.status).toBe(200);
    expect(cached.state).toBe('cached');
    expect(cached.count).toBe(2);
    expect(cached.products[0].name).toBe('Clutch kit CK-7');
    expect(cached.error).toContain('503');
    expect(cached.fetchedAt).toBe(live.fetchedAt);
  });

  it('reports state "unavailable" when there is no snapshot yet', async () => {
    interceptProducts((i) => i.reply(503, { status: 503 }));
    interceptInfo((i) => i.reply(503, { status: 503 }));

    const { response, body } = await external();

    expect(response.status).toBe(200);
    expect(body.state).toBe('unavailable');
    expect(body.products).toEqual([]);
    expect(body.error).toContain('503');
  });

  // Tested on the function directly: the Worker reads its own copy of `env`,
  // so mutating the test-side `env` would not change what the handler sees.
  it('reports "unavailable" when the partner URL is not configured', async () => {
    const result = await getExternalCatalogue({
      DB: env.DB,
      PARTNER_API_BASE_URL: '',
      PARTNER_STUDENT_ID: '71661',
      PARTNER_NAME: 'External supplier (71661)',
    });

    expect(result.state).toBe('unavailable');
    expect(result.products).toEqual([]);
    expect(result.error).toContain('PARTNER_API_BASE_URL');
    expect(result.partner.studentId).toBe('71661');
  });

  it('keeps the local catalogue working while the partner is down', async () => {
    interceptProducts((i) => i.reply(503, { status: 503 }));
    interceptInfo((i) => i.reply(503, { status: 503 }));

    const { body: ext } = await external();
    expect(ext.state).toBe('unavailable');

    const localResponse = await SELF.fetch(`${BASE}/api/products`);
    const local = await localResponse.json();

    expect(localResponse.status).toBe(200);
    expect(local.length).toBe(8);
  });
});
