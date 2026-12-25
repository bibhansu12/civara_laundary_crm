import { Router } from 'express';
import * as subscriptions from '../controllers/subscriptionController.js';
import { authenticate, requirePermission } from '../middlewares/auth.js';
import { validateBody } from '../middlewares/validate.js';
import { validateCancel } from '../validators/orderValidator.js';
import { validateSubscriptionCreate, validateSubscriptionPrice } from '../validators/subscriptionValidator.js';

const router = Router();

router.use(authenticate);
router.get('/', subscriptions.list);
// Selling a plan takes money, so it follows the payments permission.
router.post('/', requirePermission('payments'), validateBody(validateSubscriptionCreate), subscriptions.create);
router.patch('/:id', requirePermission('payments'), validateBody(validateSubscriptionPrice), subscriptions.updatePrice);
router.post('/:id/cancel', requirePermission('payments'), validateBody(validateCancel), subscriptions.cancel);

export default router;
