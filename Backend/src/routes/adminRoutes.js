import { Router } from 'express';
import * as admin from '../controllers/adminController.js';
import { authenticate, requirePermission } from '../middlewares/auth.js';
import { resetDemoLimiter } from '../middlewares/loginThrottle.js';
import { validateBody } from '../middlewares/validate.js';
import { validateImport } from '../validators/adminValidator.js';

const router = Router();

// Public: the login screen offers "Reset demo data" before anyone signs in (rate-limited).
router.post('/reset-demo', resetDemoLimiter, admin.reset);

router.use(authenticate);
router.get('/backup', requirePermission('settings'), admin.backup);
router.post('/import', requirePermission('settings'), validateBody(validateImport), admin.restore);
router.post('/website-prices', requirePermission('settings'), admin.websitePrices);
router.post('/clear-all', requirePermission('settings'), admin.clear);

export default router;
