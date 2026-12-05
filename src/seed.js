/**
 * Demo catalogue.
 *
 * The API is public and unauthenticated, because the examiner has to be able to
 * call POST/PUT/DELETE without credentials. That means anyone can empty the
 * catalogue, while the assignment requires the app to stay demonstrable until
 * the grade is awarded. So: if `products` is completely empty, these rows are
 * re-inserted. Deleting a single product does nothing special — only an empty
 * table triggers a re-seed.
 *
 * Fixed ids + INSERT OR IGNORE make a concurrent double seed harmless.
 */

import { countProducts } from './products.js';

export const SEED_PRODUCTS = [
  {
    id: 1,
    name: 'Brake disc BD-320 ventilated',
    category: 'Brakes',
    price: 48.9,
    currency: 'EUR',
    stock: 24,
    description: 'Front ventilated brake disc, 320 mm, for mid-size passenger cars.',
  },
  {
    id: 2,
    name: 'Brake pad set BP-14',
    category: 'Brakes',
    price: 31.5,
    currency: 'EUR',
    stock: 60,
    description: 'Low-dust ceramic front brake pads, four-piece set.',
  },
  {
    id: 3,
    name: 'Oil filter OF-11',
    category: 'Filters',
    price: 7.5,
    currency: 'EUR',
    stock: 140,
    description: null,
  },
  {
    id: 4,
    name: 'Cabin air filter CF-204 carbon',
    category: 'Filters',
    price: 12.8,
    currency: 'EUR',
    stock: 85,
    description: 'Activated carbon cabin filter, reduces pollen and exhaust odour.',
  },
  {
    id: 5,
    name: 'Timing belt kit TB-90',
    category: 'Engine',
    price: 129.0,
    currency: 'EUR',
    stock: 12,
    description: 'Timing belt with tensioner and two idler pulleys.',
  },
  {
    id: 6,
    name: 'Spark plug SP-6 iridium',
    category: 'Engine',
    price: 9.95,
    currency: 'EUR',
    stock: 200,
    description: 'Iridium spark plug, single piece.',
  },
  {
    id: 7,
    name: 'Shock absorber SA-55 front',
    category: 'Suspension',
    price: 86.4,
    currency: 'EUR',
    stock: 18,
    description: 'Gas-pressure front shock absorber, sold per piece.',
  },
  {
    id: 8,
    name: 'Battery 12V 70Ah 640A',
    category: 'Electrics',
    price: 94.0,
    currency: 'EUR',
    stock: 9,
    description: 'Maintenance-free lead-acid starter battery, right-hand positive terminal.',
  },
];

/**
 * Inserts the demo catalogue when the table is empty.
 * @returns {Promise<boolean>} true when rows were inserted
 */
export async function ensureSeeded(db) {
  if ((await countProducts(db)) > 0) return false;

  const now = new Date().toISOString();
  const statements = SEED_PRODUCTS.map((product) =>
    db
      .prepare(
        `INSERT OR IGNORE INTO products
           (id, name, category, price, currency, stock, description, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        product.id,
        product.name,
        product.category,
        product.price,
        product.currency,
        product.stock,
        product.description,
        now,
        now,
      ),
  );

  await db.batch(statements);
  return true;
}
