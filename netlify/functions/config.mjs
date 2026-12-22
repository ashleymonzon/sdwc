import { json } from '../../lib/core.mjs';
// Public values the admin login page needs (the anon key is safe to expose)
export default async () => json({ supabaseUrl: process.env.SUPABASE_URL, supabaseAnonKey: process.env.SUPABASE_ANON_KEY });
