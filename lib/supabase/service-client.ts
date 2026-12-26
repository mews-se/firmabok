import { createClient, type SupabaseClient } from '@supabase/supabase-js'

/**
 * Service-role client for server code: API routes, crons, API key checks.
 *
 * supabase-js refreshes sessions by default. Outside a browser that means a
 * setInterval every 30 s that is never cleared, and the timer keeps the client
 * and the request it was made in alive for as long as the process runs. The
 * Docker healthcheck makes one client every 30 s, so an idle server ran out of
 * heap after three and a half days. A service-role client has no session to
 * refresh or store, so both options are off.
 *
 * check:guards refuses createClient from supabase-js anywhere else.
 */
export function createServiceRoleClient(url: string, key: string): SupabaseClient {
  return createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
}
