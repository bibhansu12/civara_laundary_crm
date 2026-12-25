import { Router } from 'express';
import { state } from '../controllers/stateController.js';
import { authenticateAny } from '../middlewares/auth.js';

const router = Router();

router.get('/', authenticateAny, state);

export default router;
