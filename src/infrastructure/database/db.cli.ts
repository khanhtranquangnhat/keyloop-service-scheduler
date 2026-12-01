/** `node dist/infrastructure/database/db.cli.js migrate|seed` */
import { readFileSync } from 'fs';
import { join } from 'path';
import { Pool } from 'pg';
import { DB_DIR, runMigrations } from './migrator';

async function main() {
  const command = process.argv[2];
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    if (command === 'migrate' || command === 'seed') {
      const applied = await runMigrations(pool);
      console.log(`Migrations applied: ${applied.length ? applied.join(', ') : 'none pending'}`);
    }
    if (command === 'seed') {
      await pool.query(readFileSync(join(DB_DIR, 'seed.sql'), 'utf8'));
      console.log('Demo data seeded');
    }
    if (command !== 'migrate' && command !== 'seed') {
      throw new Error('Usage: db.cli <migrate|seed>');
    }
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
