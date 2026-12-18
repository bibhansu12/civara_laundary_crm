import { Router } from 'express';
import * as settings from '../controllers/settingsController.js';
import { authenticate, requirePermission } from '../middlewares/auth.js';
import { validateBody } from '../middlewares/validate.js';
import { validateSettingsUpdate } from '../validators/settingsValidator.js';

const router = Router();

router.use(authenticate);
router.get('/', settings.get);
router.patch('/', requirePermission('settings'), validateBody(validateSettingsUpdate), settings.update);

export default router;
