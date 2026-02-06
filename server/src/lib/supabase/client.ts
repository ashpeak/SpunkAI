import { createClient } from '@supabase/supabase-js';
import { config } from '../../config';

// Admin client with service role key (for server-side operations)
export const supabaseAdmin = createClient(
  config.supabase.url,
  config.supabase.serviceRoleKey,
  {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  }
);

// Regular client with anon key (for client-authenticated requests)
export const supabase = createClient(
  config.supabase.url,
  config.supabase.anonKey
);

// Create a client with user's JWT token
export const createSupabaseClient = (accessToken: string) => {
  return createClient(config.supabase.url, config.supabase.anonKey, {
    global: {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
  });
};
