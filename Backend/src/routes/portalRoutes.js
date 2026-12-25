import { Router } from 'express';
import { authenticateAny, requirePlace } from '../middlewares/auth.js';
import { validateBody } from '../middlewares/validate.js';
import { validateBulkAssign } from '../validators/orderValidator.js';
import { validatePlaceOrders, validateTripCreate, validateTripDrop } from '../validators/tripValidator.js';
import {
  cancelPlaceTrip, chooseDeliveryRider, handOver, markReady, placeHistory, receiveTrip, sendForDelivery, sendTrip,
} from '../services/portalService.js';

/** What the warehouse and washing portals can do. :place is 'warehouse' or 'washing'. */
const router = Router();

router.use(authenticateAny);
router.get('/:place/history', requirePlace, (req, res) => res.json(placeHistory(req.params.place)));
router.post('/:place/trips', requirePlace, validateBody(validateTripCreate), async (req, res) => {
  res.status(201).json(await sendTrip(req.params.place, req.body, req.staff));
});
router.delete('/:place/trips/:id', requirePlace, async (req, res) => {
  res.json(await cancelPlaceTrip(req.params.place, req.params.id));
});
router.post('/:place/trips/:id/receive', requirePlace, validateBody(validateTripDrop), async (req, res) => {
  res.json(await receiveTrip(req.params.place, req.params.id, req.body, req.staff));
});
router.post('/:place/ready', requirePlace, validateBody(validatePlaceOrders), async (req, res) => {
  res.json(await markReady(req.params.place, req.body.ids, req.staff));
});
router.post('/:place/delivery-rider', requirePlace, validateBody(validateBulkAssign), async (req, res) => {
  res.json(await chooseDeliveryRider(req.params.place, req.body, req.staff));
});
router.post('/:place/send-out', requirePlace, validateBody(validatePlaceOrders), async (req, res) => {
  res.json(await sendForDelivery(req.params.place, req.body.ids, req.staff));
});
router.post('/:place/hand-over', requirePlace, validateBody(validatePlaceOrders), async (req, res) => {
  res.json(await handOver(req.params.place, req.body.ids, req.staff));
});

export default router;
