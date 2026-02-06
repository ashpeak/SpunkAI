import { supabaseAdmin, createSupabaseClient } from '../lib/supabase';

export class AuthService {
  static async signup(email: string, password: string, name?: string) {
    const { data, error } = await supabaseAdmin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { name },
    });

    if (error) {
      return { error };
    }

    // Create a session for the new user
    const { data: sessionData, error: sessionError } =
      await supabaseAdmin.auth.signInWithPassword({
        email,
        password,
      });

    if (sessionError) {
      return { error: sessionError };
    }

    return {
      user: data.user,
      session: sessionData.session,
    };
  }

  static async login(email: string, password: string) {
    const { data, error } = await supabaseAdmin.auth.signInWithPassword({
      email,
      password,
    });

    if (error) {
      return { error };
    }

    return {
      user: data.user,
      session: data.session,
    };
  }

  static async logout(accessToken: string) {
    const supabase = createSupabaseClient(accessToken);
    const { error } = await supabase.auth.signOut();
    return { error };
  }

  static async refreshToken(refreshToken: string) {
    const { data, error } = await supabaseAdmin.auth.refreshSession({
      refresh_token: refreshToken,
    });

    if (error) {
      return { error };
    }

    return { session: data.session };
  }

  static async getCurrentUser(accessToken: string) {
    const supabase = createSupabaseClient(accessToken);
    const { data, error } = await supabase.auth.getUser();

    if (error) {
      return { error };
    }

    return { user: data.user };
  }

  static async verifyToken(accessToken: string) {
    const { data, error } = await supabaseAdmin.auth.getUser(accessToken);

    if (error) {
      return { error, user: null };
    }

    return { user: data.user, error: null };
  }
}
