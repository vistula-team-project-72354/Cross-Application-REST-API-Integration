import {
  defineWorkersConfig,
  readD1Migrations,
} from '@cloudflare/vitest-pool-workers/config';

// Tests run against a real Workers runtime with a local D1. The migrations are
// read at config time and applied in test/apply-migrations.js before each file.
const migrations = await readD1Migrations('./migrations');

export default defineWorkersConfig({
  test: {
    setupFiles: ['./test/apply-migrations.js'],
    poolOptions: {
      workers: {
        singleWorker: true,
        wrangler: { configPath: './wrangler.jsonc' },
        miniflare: {
          bindings: {
            TEST_MIGRATIONS: migrations,
            PARTNER_API_BASE_URL: 'https://partner.example',
          },
        },
      },
    },
  },
});
