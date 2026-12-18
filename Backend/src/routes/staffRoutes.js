import { Router } from 'express';
import * as staff from '../controllers/staffController.js';
import { authenticate, requirePermission } from '../middlewares/auth.js';

const router = Router();

router.use(authenticate);
router.get('/', staff.list);
router.post('/', requirePermission('staff'), staff.create);
router.patch('/:id', requirePermission('staff'), staff.update);
router.delete('/:id', requirePermission('staff'), staff.remove);

export default router;
