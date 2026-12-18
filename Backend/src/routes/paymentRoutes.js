import { Router } from 'express';
import * as payments from '../controllers/paymentController.js';
import { authenticate, requirePermission } from '../middlewares/auth.js';
import { validateBody } from '../middlewares/validate.js';
import { validatePaymentCreate } from '../validators/paymentValidator.js';

const router = Router();

router.use(authenticate);
router.get('/', payments.list);
router.post('/', requirePermission('payments'), validateBody(validatePaymentCreate), payments.create);
router.delete('/:id', requirePermission('payments'), payments.remove);

export default router;
