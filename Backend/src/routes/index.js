import { Router } from 'express';
import { ApiError } from '../utils/errors.js';
import adminRoutes from './adminRoutes.js';
import attendanceRoutes from './attendanceRoutes.js';
import authRoutes from './authRoutes.js';
import createCollectionRouter from './collectionRoutes.js';
import inventoryRoutes from './inventoryRoutes.js';
import messageRoutes from './messageRoutes.js';
import notificationRoutes from './notificationRoutes.js';
import orderRoutes from './orderRoutes.js';
import paymentRoutes from './paymentRoutes.js';
import settingsRoutes from './settingsRoutes.js';
import staffRoutes from './staffRoutes.js';
import stateRoutes from './stateRoutes.js';

const api = Router();

api.get('/health', (_req, res) => {
  res.json({ ok: true, name: 'Civara Laundry CRM API', version: '1.0.0', time: new Date().toISOString() });
});

api.use('/auth', authRoutes);
api.use('/state', stateRoutes);
api.use('/admin', adminRoutes);
api.use('/settings', settingsRoutes);
api.use('/staff', staffRoutes);
api.use('/orders', orderRoutes);
api.use('/payments', paymentRoutes);
api.use('/inventory', inventoryRoutes);
api.use('/attendance', attendanceRoutes);
api.use('/messages', messageRoutes);
api.use('/notifications', notificationRoutes);

api.use('/customers', createCollectionRouter('customers', 'customers'));
api.use('/services', createCollectionRouter('services', 'services'));
api.use('/garments', createCollectionRouter('garments', 'services'));
api.use('/addons', createCollectionRouter('addons', 'services'));
api.use('/coupons', createCollectionRouter('coupons', 'services'));
api.use('/expenses', createCollectionRouter('expenses', 'expenses'));
api.use('/tasks', createCollectionRouter('tasks', 'tasks'));

// Unknown API route -> JSON 404 instead of the SPA fallback.
api.use((req, _res, next) => {
  next(ApiError.notFound(`No API route for ${req.method} ${req.originalUrl}.`));
});

export default api;
