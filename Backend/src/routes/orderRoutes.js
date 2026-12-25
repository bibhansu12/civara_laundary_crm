import { Router } from 'express';
import * as orders from '../controllers/orderController.js';
import { authenticate, requirePermission } from '../middlewares/auth.js';
import { validateBody } from '../middlewares/validate.js';
import {
  validateBulkAssign, validateBulkCancel, validateBulkStatus, validateCancel, validateOrderCreate, validateOrderEdit, validateOrderStatus,
} from '../validators/orderValidator.js';

const router = Router();

router.use(authenticate);
router.get('/', orders.list);

router.post('/', requirePermission('orders'), validateBody(validateOrderCreate), orders.create);
router.put('/:id', requirePermission('orders'), validateBody(validateOrderEdit), orders.edit);
router.patch('/:id', requirePermission('orders'), validateBody(validateOrderEdit), orders.patch);
router.delete('/:id', requirePermission('orders'), orders.remove);

router.post('/bulk-status', requirePermission('orders'), validateBody(validateBulkStatus), orders.bulkStatus);
router.post('/bulk-assign', requirePermission('orders'), validateBody(validateBulkAssign), orders.bulkAssign);
router.post('/bulk-cancel', requirePermission('orders'), validateBody(validateBulkCancel), orders.bulkCancel);

router.post('/:id/status', requirePermission('orders'), validateBody(validateOrderStatus), orders.status);
router.post('/:id/cancel', requirePermission('orders'), validateBody(validateCancel), orders.cancel);

export default router;
