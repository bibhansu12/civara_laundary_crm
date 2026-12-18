import { Router } from 'express';
import { state } from '../controllers/stateController.js';
import { authenticate } from '../middlewares/auth.js';

const router = Router();

router.get('/', authenticate, state);

export default router;
