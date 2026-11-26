import { endOwnSupportSession, supportLogin } from '../controllers/platformController';
import { Router } from 'express';
import { login, getMe, updateMe, changePassword, requestPasswordReset } from '../controllers/authController';
import { authenticateJWT } from '../middlewares/auth';
import { validate } from '../middlewares/validate';
import { createAuthRateLimit, createLoginAccountLimit, createLoginIpLimit } from '../middlewares/rateLimit';
import { loginBody } from '../schemas';

const router = Router();

// Unified login for all roles (Admin, Operator, Driver)
router.post('/login', createLoginIpLimit(), createLoginAccountLimit('username'), validate({ body: loginBody }), login);

// Forgotten passwords are reset by an operator/admin (no self-service reset).
// This just notifies all Admins + Operators that someone needs a reset.
router.post('/request-reset', createAuthRateLimit(), requestPasswordReset);

// Authenticated profile management
router.get('/me', authenticateJWT, getMe);
// Linaul support sessions: one-time link → sign-in that ends with the session (controllers/platformController.ts).
router.post('/support-login', createAuthRateLimit(), supportLogin);
router.post('/support-session/end', authenticateJWT, endOwnSupportSession);
router.patch('/me', authenticateJWT, updateMe);
router.post('/change-password', authenticateJWT, changePassword);

export default router;
