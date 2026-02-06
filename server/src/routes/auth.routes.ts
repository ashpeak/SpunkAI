import { Hono } from 'hono';
import { AuthController } from '../controllers/auth.controller';

export const authRoutes = new Hono();

// POST /api/auth/signup
authRoutes.post('/signup', AuthController.signup);

// POST /api/auth/login
authRoutes.post('/login', AuthController.login);

// POST /api/auth/logout
authRoutes.post('/logout', AuthController.logout);

// POST /api/auth/refresh
authRoutes.post('/refresh', AuthController.refreshToken);

// GET /api/auth/me
authRoutes.get('/me', AuthController.getCurrentUser);
