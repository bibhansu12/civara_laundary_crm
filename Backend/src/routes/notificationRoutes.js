import { Router } from 'express';
import * as notifications from '../controllers/notificationController.js';
import { authenticate } from '../middlewares/auth.js';

const router = Router();

// Notifications are personal to every signed-in role, so no extra permission is needed.
router.use(authenticate);
router.get('/', notifications.list);
router.post('/read-all', notifications.markAll);
router.delete('/', notifications.clear);
router.post('/:id/read', notifications.markOne);

export default router;
