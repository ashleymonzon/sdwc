import { json, supabaseUrl, supabaseAnonKey } from '../../lib/core.mjs';
// Public values the admin login page needs (the anon key is safe to expose)
export default async () => json({ supabaseUrl: supabaseUrl(), supabaseAnonKey: supabaseAnonKey() });
