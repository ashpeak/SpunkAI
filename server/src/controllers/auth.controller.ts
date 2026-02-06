import type { Context } from 'hono';
import { AuthService } from '../services/auth.service';

export class AuthController {
  static async signup(c: Context) {
    try {
      const { email, password, name } = await c.req.json();

      if (!email || !password) {
        return c.json({ error: 'Email and password are required' }, 400);
      }

      const result = await AuthService.signup(email, password, name);

      if (result.error) {
        return c.json({ error: result.error.message }, 400);
      }

      return c.json({ user: result.user, session: result.session }, 201);
    } catch (error) {
      console.error('Signup error:', error);
      return c.json({ error: 'Failed to sign up' }, 500);
    }
  }

  static async login(c: Context) {
    try {
      const { email, password } = await c.req.json();

      if (!email || !password) {
        return c.json({ error: 'Email and password are required' }, 400);
      }

      const result = await AuthService.login(email, password);

      if (result.error) {
        return c.json({ error: result.error.message }, 401);
      }

      return c.json({ user: result.user, session: result.session });
    } catch (error) {
      console.error('Login error:', error);
      return c.json({ error: 'Failed to log in' }, 500);
    }
  }

  static async logout(c: Context) {
    try {
      const accessToken = c.req.header('Authorization')?.replace('Bearer ', '');

      if (!accessToken) {
        return c.json({ error: 'No access token provided' }, 401);
      }

      await AuthService.logout(accessToken);
      return c.json({ message: 'Logged out successfully' });
    } catch (error) {
      console.error('Logout error:', error);
      return c.json({ error: 'Failed to log out' }, 500);
    }
  }

  static async refreshToken(c: Context) {
    try {
      const { refreshToken } = await c.req.json();

      if (!refreshToken) {
        return c.json({ error: 'Refresh token is required' }, 400);
      }

      const result = await AuthService.refreshToken(refreshToken);

      if (result.error) {
        return c.json({ error: result.error.message }, 401);
      }

      return c.json({ session: result.session });
    } catch (error) {
      console.error('Refresh token error:', error);
      return c.json({ error: 'Failed to refresh token' }, 500);
    }
  }

  static async getCurrentUser(c: Context) {
    try {
      const accessToken = c.req.header('Authorization')?.replace('Bearer ', '');

      if (!accessToken) {
        return c.json({ error: 'No access token provided' }, 401);
      }

      const result = await AuthService.getCurrentUser(accessToken);

      if (result.error) {
        return c.json({ error: result.error.message }, 401);
      }

      return c.json({ user: result.user });
    } catch (error) {
      console.error('Get current user error:', error);
      return c.json({ error: 'Failed to get current user' }, 500);
    }
  }
}
