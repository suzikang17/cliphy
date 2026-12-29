import { createClient } from "@supabase/supabase-js";

// The server's own client, with the project's secret key (sb_secret_…), which
// gets past row-level security. Supabase refuses that key when a request comes
// from a browser, so it lives only here. No session of its own to keep or
// renew: who is asking is worked out per request in middleware/auth.ts.
export const supabase = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
  auth: { persistSession: false, autoRefreshToken: false },
});
