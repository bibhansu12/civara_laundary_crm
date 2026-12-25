import { Router } from 'express';
import { account, autoSignIn, bootstrap, me, signIn, signOut, signUp } from '../controllers/authController.js';
import { authenticateAny } from '../middlewares/auth.js';
import { validateBody } from '../middlewares/validate.js';
import { validateAccountUpdate, validateLogin, validateSignup } from '../validators/authValidator.js';

const router = Router();

router.get('/bootstrap', bootstrap);
router.post('/signup', validateBody(validateSignup), signUp);
router.post('/login', validateBody(validateLogin), signIn);
router.post('/auto-login', autoSignIn);
router.post('/logout', authenticateAny, signOut);
router.get('/me', authenticateAny, me);
router.patch('/account', authenticateAny, validateBody(validateAccountUpdate), account);

export default router;
