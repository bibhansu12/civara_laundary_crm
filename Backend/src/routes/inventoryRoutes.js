import { Router } from 'express';
import * as inventory from '../controllers/inventoryController.js';
import { authenticate, requirePermission } from '../middlewares/auth.js';
import { validateBody } from '../middlewares/validate.js';
import { validateStockMove } from '../validators/collectionValidators.js';
import { createCollectionRouter } from './collectionRoutes.js';

const router = Router();

router.use(authenticate);
router.post('/:id/stock-moves', requirePermission('inventory'), validateBody(validateStockMove), inventory.stock);
router.use('/', createCollectionRouter('inventory', 'inventory'));

export default router;
