import { Router } from 'express';
import { authenticate, requirePermission } from '../middlewares/auth.js';
import { getActivity, listActivity } from '../services/activityService.js';

const router = Router();

// Read only: entries are written by the database layer with every save and cannot be changed.
router.use(authenticate, requirePermission('reports'));
router.get('/', async (req, res) => res.json(await listActivity(req.query)));
router.get('/:id', async (req, res) => res.json(await getActivity(req.params.id)));

export default router;
