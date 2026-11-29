import fs from 'fs';
import path from 'path';
import 'dotenv/config';

const schemaPath = path.resolve(process.cwd(), 'supabase', 'schema.sql');

async function main() {
  if (!fs.existsSync(schemaPath)) {
    console.error('Could not find supabase/schema.sql');
    process.exit(1);
  }
  const sql = fs.readFileSync(schemaPath, 'utf8');
  const accessToken = (process.env.SUPABASE_ACCESS_TOKEN || '').trim();
  const projectRef =
    (process.env.SUPABASE_PROJECT_REF || '').trim() ||
    ((process.env.SUPABASE_URL || '').match(/https:\/\/([a-z0-9]+)\.supabase\.co/i)?.[1] ?? '');

  if (accessToken && projectRef) {
    console.log(`Applying supabase/schema.sql to Supabase project ${projectRef}...`);
    const res = await fetch(`https://api.supabase.com/v1/projects/${projectRef}/database/query`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ query: sql }),
    });
    const text = await res.text();
    if (!res.ok) {
      console.error(`Supabase migration failed (${res.status}): ${text}`);
      process.exit(1);
    }
    console.log('Supabase schema migration completed successfully.');
    return;
  }

  console.log('No SUPABASE_ACCESS_TOKEN + SUPABASE_PROJECT_REF found in environment.');
  console.log('To migrate your Supabase database:');
  console.log('  1. Open your Supabase Dashboard -> SQL Editor, paste supabase/schema.sql, and click Run.');
  console.log('  2. OR set SUPABASE_ACCESS_TOKEN and SUPABASE_URL (or SUPABASE_PROJECT_REF) in .env and run: npm run db:migrate');
  console.log('  3. OR run via Supabase CLI: npx supabase db push');
  process.exit(0);
}

main().catch((err) => {
  console.error('Migration error:', err);
  process.exit(1);
});
