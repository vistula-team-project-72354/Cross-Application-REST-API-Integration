/**
 * Kate Market — Worker entry point and API router.
 *
 * Static files in ./public are served by Workers Static Assets before this
 * Worker runs. Anything that matches no file lands here, which is how /api/*
 * is routed. See wrangler.jsonc.
 */

import { HttpError, errorResponse, json, noContent, preflight, requireMethod } from './http.js';
import { validateProductPayload } from './validation.js';
import * as repo from './products.js';
import { ensureSeeded } from './seed.js';
import { getExternalCatalogue } from './partner.js';

const CONTRACT_VERSION = '1.0';

function appInfo(env) {
  return {
    studentId: env.STUDENT_ID,
    appName: env.APP_NAME,
    version: env.APP_VERSION,
    technology: 'Cloudflare Workers + D1 (JavaScript)',
    partnerStudentId: env.PARTNER_STUDENT_ID,
    partnerApiConfigured: String(env.PARTNER_API_BASE_URL ?? '').trim() !== '',
    contractVersion: CONTRACT_VERSION,
  };
}

function parseId(raw) {
  if (!/^\d+$/.test(raw)) {
    throw new HttpError(400, `"${raw}" is not a valid product id — expected a positive integer`);
  }
  const id = Number(raw);
  if (id < 1 || !Number.isSafeInteger(id)) {
    throw new HttpError(400, `"${raw}" is not a valid product id — expected a positive integer`);
  }
  return id;
}

async function readProductPayload(request) {
  let body;
  try {
    body = await request.json();
  } catch {
    throw new HttpError(400, 'Request body must be valid JSON');
  }

  const { ok, value, errors } = validateProductPayload(body);
  if (!ok) throw new HttpError(400, 'Product payload is invalid', errors);
  return value;
}

async function route(request, env, url, path) {
  const method = request.method;

  if (path === '/api/health') {
    requireMethod(method, ['GET']);
    return json({ status: 'ok', time: new Date().toISOString() });
  }

  if (path === '/api/info') {
    requireMethod(method, ['GET']);
    return json(appInfo(env));
  }

  // Must be matched before /api/products/:id, otherwise "statistics" would be
  // parsed as an id.
  if (path === '/api/products/statistics') {
    requireMethod(method, ['GET']);
    await ensureSeeded(env.DB);
    return json(await repo.statistics(env.DB, env));
  }

  if (path === '/api/products') {
    if (method === 'GET') {
      await ensureSeeded(env.DB);
      const rows = await repo.listProducts(env.DB, {
        name: url.searchParams.get('name') ?? undefined,
        category: url.searchParams.get('category') ?? undefined,
      });
      return json(rows.map((row) => repo.toApi(row, env)));
    }

    if (method === 'POST') {
      const value = await readProductPayload(request);
      const row = await repo.createProduct(env.DB, value);
      return json(repo.toApi(row, env), 201, { Location: `/api/products/${row.id}` });
    }

    requireMethod(method, ['GET', 'POST']);
  }

  const idMatch = path.match(/^\/api\/products\/([^/]+)$/);
  if (idMatch) {
    const id = parseId(idMatch[1]);

    if (method === 'GET') {
      const row = await repo.getProduct(env.DB, id);
      if (!row) throw new HttpError(404, `Product ${id} does not exist`);
      return json(repo.toApi(row, env));
    }

    if (method === 'PUT') {
      const value = await readProductPayload(request);
      const row = await repo.updateProduct(env.DB, id, value);
      if (!row) throw new HttpError(404, `Product ${id} does not exist`);
      return json(repo.toApi(row, env));
    }

    if (method === 'DELETE') {
      const deleted = await repo.deleteProduct(env.DB, id);
      if (!deleted) throw new HttpError(404, `Product ${id} does not exist`);
      return noContent();
    }

    requireMethod(method, ['GET', 'PUT', 'DELETE']);
  }

  if (path === '/api/external/products') {
    requireMethod(method, ['GET']);
    const result = await getExternalCatalogue(env);
    return json({
      source: 'partner-api',
      state: result.state,
      partner: result.partner,
      fetchedAt: result.fetchedAt,
      count: result.products.length,
      skipped: result.skipped,
      warnings: result.warnings,
      error: result.error,
      products: result.products,
    });
  }

  throw new HttpError(404, `No API route matches ${url.pathname}`);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';

    if (!path.startsWith('/api')) {
      // Static assets are handled before the Worker, so reaching this means the
      // file does not exist.
      return errorResponse(404, 'Not found', url.pathname);
    }

    if (request.method === 'OPTIONS') return preflight();

    try {
      return await route(request, env, url, path);
    } catch (error) {
      if (error instanceof HttpError) {
        return errorResponse(error.status, error.message, url.pathname, error.details);
      }
      console.error('Unhandled error:', error);
      return errorResponse(500, 'Unexpected server error', url.pathname);
    }
  },
};
