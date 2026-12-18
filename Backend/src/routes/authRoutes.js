import { Router } from 'express';
import { account, bootstrap, me, signIn, signOut, signUp } from '../controllers/authController.js';
import { authenticate } from '../middlewares/auth.js';
import { validateBody } from '../middlewares/validate.js';
import { validateAccountUpdate, validateLogin, validateSignup } from '../validators/authValidator.js';

const router = Router();

router.get('/bootstrap', bootstrap);
router.post('/signup', validateBody(validateSignup), signUp);
router.post('/login', validateBody(validateLogin), signIn);
router.post('/logout', authenticate, signOut);
router.get('/me', authenticate, me);
router.patch('/account', authenticate, validateBody(validateAccountUpdate), account);

export default router;
