/**
 * Own product catalogue: all database access for the `products` table.
 * Nothing here knows about HTTP.
 */

import { round2 } from './validation.js';

const COLUMNS = `
  id,
  name,
  category,
  price,
  currency,
  stock,
  description,
  created_at AS createdAt,
  updated_at AS updatedAt
`;

/** Database row -> the JSON shape defined in API-CONTRACT.md section 2. */
export function toApi(row, env) {
  return {
    id: row.id,
    name: row.name,
    category: row.category,
    price: row.price,
    currency: row.currency,
    stock: row.stock,
    description: row.description,
    supplierId: env.STUDENT_ID,
    supplierName: env.APP_NAME,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export async function countProducts(db) {
  const row = await db.prepare('SELECT COUNT(*) AS count FROM products').first();
  return row?.count ?? 0;
}

export async function listProducts(db, { name, category } = {}) {
  const conditions = [];
  const binds = [];

  if (typeof name === 'string' && name.trim() !== '') {
    conditions.push('LOWER(name) LIKE ?');
    binds.push(`%${name.trim().toLowerCase()}%`);
  }
  if (typeof category === 'string' && category.trim() !== '') {
    conditions.push('LOWER(COALESCE(category, \'\')) = ?');
    binds.push(category.trim().toLowerCase());
  }

  let sql = `SELECT ${COLUMNS} FROM products`;
  if (conditions.length > 0) sql += ` WHERE ${conditions.join(' AND ')}`;
  sql += ' ORDER BY id';

  const statement = db.prepare(sql);
  const bound = binds.length > 0 ? statement.bind(...binds) : statement;
  const { results } = await bound.all();
  return results ?? [];
}

export async function getProduct(db, id) {
  const row = await db.prepare(`SELECT ${COLUMNS} FROM products WHERE id = ?`).bind(id).first();
  return row ?? null;
}

export async function createProduct(db, value) {
  const now = new Date().toISOString();
  return await db
    .prepare(
      `INSERT INTO products (name, category, price, currency, stock, description, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       RETURNING ${COLUMNS}`,
    )
    .bind(value.name, value.category, value.price, value.currency, value.stock, value.description, now, now)
    .first();
}

export async function updateProduct(db, id, value) {
  const now = new Date().toISOString();
  const row = await db
    .prepare(
      `UPDATE products
          SET name = ?, category = ?, price = ?, currency = ?, stock = ?, description = ?, updated_at = ?
        WHERE id = ?
        RETURNING ${COLUMNS}`,
    )
    .bind(value.name, value.category, value.price, value.currency, value.stock, value.description, now, id)
    .first();
  return row ?? null;
}

export async function deleteProduct(db, id) {
  const result = await db.prepare('DELETE FROM products WHERE id = ?').bind(id).run();
  return (result.meta?.changes ?? 0) > 0;
}

export async function statistics(db, env) {
  const totals = await db
    .prepare(
      `SELECT COUNT(*)                      AS count,
              COALESCE(SUM(stock), 0)       AS totalStock,
              COALESCE(AVG(price), 0)       AS averagePrice,
              COALESCE(MIN(price), 0)       AS minPrice,
              COALESCE(MAX(price), 0)       AS maxPrice,
              COALESCE(SUM(price * stock), 0) AS inventoryValue
         FROM products`,
    )
    .first();

  const { results } = await db
    .prepare(
      `SELECT COALESCE(category, 'Uncategorised') AS category,
              COUNT(*)                            AS count
         FROM products
        GROUP BY COALESCE(category, 'Uncategorised')
        ORDER BY count DESC, category ASC`,
    )
    .all();

  return {
    studentId: env.STUDENT_ID,
    appName: env.APP_NAME,
    count: totals?.count ?? 0,
    totalStock: totals?.totalStock ?? 0,
    averagePrice: round2(totals?.averagePrice ?? 0),
    minPrice: round2(totals?.minPrice ?? 0),
    maxPrice: round2(totals?.maxPrice ?? 0),
    inventoryValue: round2(totals?.inventoryValue ?? 0),
    currency: 'EUR',
    byCategory: results ?? [],
    generatedAt: new Date().toISOString(),
  };
}
