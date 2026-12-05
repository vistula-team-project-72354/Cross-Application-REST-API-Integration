/*
 * Local stand-in for the partner application.
 *
 * The partner app is deployed independently and may be down while you work on
 * this one. This stub answers the two endpoints of API-CONTRACT.md so the
 * integration can be developed and demonstrated locally.
 *
 *   node tools/partner-stub.mjs            # healthy partner on :8788
 *   node tools/partner-stub.mjs --fail     # always answers 503
 *   node tools/partner-stub.mjs --slow     # answers after 8 s, to trip the 5 s timeout
 *   node tools/partner-stub.mjs --port 9000
 *
 * Then point the Worker at it in .dev.vars:
 *   PARTNER_API_BASE_URL = "http://localhost:8788"
 */

import { createServer } from 'node:http';

const args = process.argv.slice(2);
const fail = args.includes('--fail');
const slow = args.includes('--slow');
const portIndex = args.indexOf('--port');
const port = portIndex !== -1 ? Number(args[portIndex + 1]) : 8788;

const INFO = {
  studentId: '71661',
  appName: 'Partner stub (local)',
  version: '0.0.0-stub',
  technology: 'Node.js http (local development stub)',
  partnerStudentId: '72354',
};

const PRODUCTS = [
  {
    id: 101,
    name: 'Clutch kit CK-7',
    category: 'Transmission',
    price: 210.0,
    currency: 'EUR',
    stock: 5,
    description: 'Clutch disc, pressure plate and release bearing.',
    supplierId: '71661',
    supplierName: INFO.appName,
  },
  {
    id: 102,
    name: 'Radiator RD-19',
    category: 'Cooling',
    price: 142.75,
    currency: 'EUR',
    stock: 3,
    description: 'Aluminium radiator with plastic tanks.',
    supplierId: '71661',
    supplierName: INFO.appName,
  },
  {
    id: 103,
    name: 'Water pump WP-3',
    category: 'Cooling',
    price: 58.4,
    currency: 'EUR',
    stock: 0,
    description: null,
    supplierId: '71661',
    supplierName: INFO.appName,
  },
];

function send(response, status, payload) {
  const body = JSON.stringify(payload);
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Content-Length': Buffer.byteLength(body),
  });
  response.end(body);
}

const server = createServer(async (request, response) => {
  const path = new URL(request.url, `http://localhost:${port}`).pathname.replace(/\/+$/, '') || '/';
  console.log(`${request.method} ${path}`);

  if (slow) await new Promise((resolve) => setTimeout(resolve, 8000));

  if (fail) {
    send(response, 503, {
      status: 503,
      error: 'Service Unavailable',
      message: 'partner stub started with --fail',
      path,
    });
    return;
  }

  if (path === '/api/products') {
    send(response, 200, PRODUCTS);
    return;
  }
  if (path === '/api/info') {
    send(response, 200, INFO);
    return;
  }

  send(response, 404, { status: 404, error: 'Not Found', message: 'no such route', path });
});

server.listen(port, () => {
  const mode = fail ? 'FAILING (503)' : slow ? 'SLOW (8 s)' : 'healthy';
  console.log(`Partner stub listening on http://localhost:${port} — ${mode}`);
  console.log(`  GET http://localhost:${port}/api/products`);
  console.log(`  GET http://localhost:${port}/api/info`);
});
