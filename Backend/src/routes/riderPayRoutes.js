import { Router } from 'express';
import { authenticate, requirePermission } from '../middlewares/auth.js';
import { validateBody } from '../middlewares/validate.js';
import { validateEarning, validateRates, validateRecount, validateRiderPay } from '../validators/riderPayValidator.js';
import { correctEarning, recountEarnings, setRates, setRiderPay } from '../services/riderPayService.js';

const router = Router();

router.use(authenticate, requirePermission('staff'));
router.put('/rates', validateBody(validateRates), async (req, res) => res.json(await setRates(req.body)));
router.put('/riders/:id', validateBody(validateRiderPay), async (req, res) => res.json(await setRiderPay(req.params.id, req.body)));
router.put('/recount', validateBody(validateRecount), async (req, res) => res.json(await recountEarnings(req.body)));
router.patch('/earnings/:id', validateBody(validateEarning), async (req, res) => res.json(await correctEarning(req.params.id, req.body)));

export default router;
