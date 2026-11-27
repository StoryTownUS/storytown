/* The block's `createClient()` (its lib/supabase/client.ts makes an @supabase/ssr browser client) → OUR one browser
   client (lib/supabase.ts), so the consent page sees the same sign-in as the rest of the live site. */
import { getSupabase } from '@/lib/supabase';

export const createClient = getSupabase;
