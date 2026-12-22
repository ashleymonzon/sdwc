import { json, supabaseUrl, supabaseAnonKey, supabaseServiceKey, supabaseEnvNames } from '../../lib/core.mjs';
// Public values the admin login page needs (the anon key is safe to expose).
// "found" lists setting NAMES only, to help with setup.
export default async () => json({
  supabaseUrl: supabaseUrl() || null,
  supabaseAnonKey: supabaseAnonKey() || null,
  serverKey: supabaseServiceKey() ? 'set' : 'missing',
  found: supabaseEnvNames(),
});
