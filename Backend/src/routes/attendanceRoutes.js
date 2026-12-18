import { Router } from 'express';
import * as attendance from '../controllers/attendanceController.js';
import { authenticate, requirePermission } from '../middlewares/auth.js';
import { validateBody } from '../middlewares/validate.js';
import { validateAttendance } from '../validators/collectionValidators.js';

const router = Router();

router.use(authenticate);
router.get('/', attendance.list);
router.put('/', requirePermission('attendance'), validateBody(validateAttendance), attendance.put);

export default router;
