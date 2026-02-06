import type { Context, Next } from 'hono';
import { AuthService } from '../services/auth.service';

export const authMiddleware = async (c: Context, next: Next) => {
  const authHeader = c.req.header('Authorization');

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return c.json({ error: 'Unauthorized: No token provided' }, 401);
  }

  const token = authHeader.replace('Bearer ', '');

  try {
    const { user, error } = await AuthService.verifyToken(token);

    if (error || !user) {
      return c.json({ error: 'Unauthorized: Invalid token' }, 401);
    }

    // Set user info in context for downstream handlers
    c.set('userId', user.id);
    c.set('userEmail', user.email);
    c.set('user', user);

    await next();
  } catch (error) {
    console.error('Auth middleware error:', error);
    return c.json({ error: 'Unauthorized: Token verification failed' }, 401);
  }
};
