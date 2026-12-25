import { Router } from 'express';
import { authenticate, requirePermission } from '../middlewares/auth.js';
import { validateBody } from '../middlewares/validate.js';
import { validateTripCreate } from '../validators/tripValidator.js';
import { assignTrip, cancelTrip } from '../services/tripService.js';

const router = Router();

router.use(authenticate, requirePermission('orders'));
router.post('/', validateBody(validateTripCreate), async (req, res) => {
  res.status(201).json(await assignTrip(req.body, req.staff.id));
});
router.delete('/:id', async (req, res) => res.json(await cancelTrip(req.params.id)));

export default router;
