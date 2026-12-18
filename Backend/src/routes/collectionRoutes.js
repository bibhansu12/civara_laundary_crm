import { Router } from 'express';
import { collectionController } from '../controllers/collectionController.js';
import { authenticate, requirePermission } from '../middlewares/auth.js';

/**
 * Standard CRUD router for a collection:
 *   GET    /            list
 *   POST   /            create (permission required)
 *   PATCH  /:id         update (permission required)
 *   DELETE /:id         delete (permission required)
 */
export function createCollectionRouter(collection, permissionKey) {
  const router = Router();
  const ctrl = collectionController(collection);

  router.use(authenticate);
  router.get('/', ctrl.list);
  router.post('/', requirePermission(permissionKey), ctrl.create);
  router.patch('/:id', requirePermission(permissionKey), ctrl.update);
  router.delete('/:id', requirePermission(permissionKey), ctrl.remove);

  return router;
}

export default createCollectionRouter;
