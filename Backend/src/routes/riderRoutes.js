import { Router } from 'express';
import { authenticateAny, requirePermission } from '../middlewares/auth.js';
import { validateBody } from '../middlewares/validate.js';
import {
  validateRiderDelivery, validateRiderDropPickup, validateRiderMissed, validateRiderNewDelivery, validateRiderNewPickup, validateRiderPayment, validateRiderPickup,
} from '../validators/riderValidator.js';
import {
  addPickup, collectAfterDelivery, completeDelivery, dropPickup, markPickedUp, missDelivery, riderHistory, startDelivery, takeDelivery,
} from '../services/riderService.js';
import { validateAccept, validateReject, validateTripDrop } from '../validators/tripValidator.js';
import { acceptWork, dropTrip, finishTask, rejectWork } from '../services/tripService.js';

const router = Router();

router.use(authenticateAny, requirePermission('delivery'));
router.get('/history', (req, res) => res.json(riderHistory(req.query.riderId, req.staff)));
router.post('/pickups', validateBody(validateRiderNewPickup), async (req, res) => {
  res.status(201).json(await addPickup(req.body, req.staff));
});
router.post('/deliveries', validateBody(validateRiderNewDelivery), async (req, res) => {
  res.json(await takeDelivery(req.body, req.staff));
});
router.post('/accept', validateBody(validateAccept), async (req, res) => res.json(await acceptWork(req.body, req.staff)));
router.post('/reject', validateBody(validateReject), async (req, res) => res.json(await rejectWork(req.body, req.staff)));
router.post('/tasks/:id/done', async (req, res) => res.json(await finishTask(req.params.id, req.staff)));
router.post('/trips/:id/drop', validateBody(validateTripDrop), async (req, res) => {
  res.json(await dropTrip(req.params.id, req.body, req.staff));
});
router.post('/orders/:id/picked-up', validateBody(validateRiderPickup), async (req, res) => {
  res.json(await markPickedUp(req.params.id, req.body.pieces, req.staff));
});
router.post('/orders/:id/dropped', validateBody(validateRiderDropPickup), async (req, res) => {
  res.json(await dropPickup(req.params.id, req.body, req.staff));
});
router.post('/orders/:id/start', async (req, res) => res.json(await startDelivery(req.params.id, req.staff)));
router.post('/orders/:id/deliver', validateBody(validateRiderDelivery), async (req, res) => {
  res.json(await completeDelivery(req.params.id, req.body.payment, req.staff));
});
router.post('/orders/:id/not-delivered', validateBody(validateRiderMissed), async (req, res) => {
  res.json(await missDelivery(req.params.id, req.body, req.staff));
});
router.post('/orders/:id/collect', validateBody(validateRiderPayment), async (req, res) => {
  res.json(await collectAfterDelivery(req.params.id, req.body, req.staff));
});

export default router;
