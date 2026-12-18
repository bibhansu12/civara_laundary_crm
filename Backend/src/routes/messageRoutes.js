import { Router } from 'express';
import * as messages from '../controllers/messageController.js';
import { authenticate, requirePermission } from '../middlewares/auth.js';
import { validateBody } from '../middlewares/validate.js';
import { validateMessageCreate, validateThreadRead } from '../validators/messageValidator.js';

const router = Router();

router.use(authenticate);
router.get('/', messages.list);
router.post('/', requirePermission('messages'), validateBody(validateMessageCreate), messages.create);
router.post('/read-thread', requirePermission('messages'), validateBody(validateThreadRead), messages.readThread);

export default router;
