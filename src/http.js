/**
 * HTTP helpers: JSON responses, CORS and the single error shape agreed with the
 * partner in API-CONTRACT.md section 4.
 */

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '86400',
};

const STATUS_TEXT = {
  400: 'Bad Request',
  404: 'Not Found',
  405: 'Method Not Allowed',
  500: 'Internal Server Error',
  502: 'Bad Gateway',
};

/** An error that the router turns into a contract-shaped JSON response. */
export class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.details = details;
  }
}

export function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...CORS_HEADERS,
      ...headers,
    },
  });
}

export function noContent() {
  return new Response(null, { status: 204, headers: { ...CORS_HEADERS } });
}

export function preflight() {
  return new Response(null, { status: 204, headers: { ...CORS_HEADERS } });
}

export function errorResponse(status, message, path, details) {
  const body = {
    status,
    error: STATUS_TEXT[status] ?? 'Error',
    message,
    path,
  };
  if (details !== undefined) body.details = details;
  return json(body, status);
}

/** Throws 405 unless the method is in `allowed`. */
export function requireMethod(method, allowed) {
  if (!allowed.includes(method)) {
    throw new HttpError(405, `${method} is not allowed here. Allowed: ${allowed.join(', ')}`);
  }
}
