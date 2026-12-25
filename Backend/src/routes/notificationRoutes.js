import { Router } from 'express';
import * as notifications from '../controllers/notificationController.js';
import { authenticateAny } from '../middlewares/auth.js';
import { ApiError } from '../utils/errors.js';
import { PLACE_ROLES } from '../utils/util.js';

const router = Router();

// Every signed-in role may use these, riders included: the service limits riders to their own notifications.
// Warehouse and washing staff have none: the shop's list holds customers and money.
router.use(authenticateAny, (req, _res, next) => next(PLACE_ROLES.includes(req.staff.role) ? ApiError.forbidden('This login has no notifications.') : undefined));
router.get('/', notifications.list);
router.post('/read-all', notifications.markAll);
router.delete('/', notifications.clear);
router.post('/:id/read', notifications.markOne);

export default router;
