import { Router } from 'express';
import { ApiError } from '../utils/errors.js';
import activityRoutes from './activityRoutes.js';
import adminRoutes from './adminRoutes.js';
import attendanceRoutes from './attendanceRoutes.js';
import authRoutes from './authRoutes.js';
import createCollectionRouter from './collectionRoutes.js';
import inventoryRoutes from './inventoryRoutes.js';
import messageRoutes from './messageRoutes.js';
import notificationRoutes from './notificationRoutes.js';
import orderRoutes from './orderRoutes.js';
import paymentRoutes from './paymentRoutes.js';
import portalRoutes from './portalRoutes.js';
import publicRoutes from './publicRoutes.js';
import riderPayRoutes from './riderPayRoutes.js';
import riderRoutes from './riderRoutes.js';
import settingsRoutes from './settingsRoutes.js';
import staffRoutes from './staffRoutes.js';
import stateRoutes from './stateRoutes.js';
import subscriptionRoutes from './subscriptionRoutes.js';
import tripRoutes from './tripRoutes.js';

const api = Router();

api.get('/health', (_req, res) => {
  res.json({ ok: true, name: 'Civara Laundry CRM API', version: '1.0.0', time: new Date().toISOString() });
});

// No sign-in: the public website posts pickup requests here.
api.use('/public', publicRoutes);
api.use('/auth', authRoutes);
api.use('/state', stateRoutes);
api.use('/admin', adminRoutes);
api.use('/activity', activityRoutes);
api.use('/settings', settingsRoutes);
api.use('/staff', staffRoutes);
api.use('/orders', orderRoutes);
api.use('/payments', paymentRoutes);
api.use('/rider', riderRoutes);
api.use('/portal', portalRoutes);
api.use('/rider-pay', riderPayRoutes);
api.use('/warehouse-trips', tripRoutes);
api.use('/subscriptions', subscriptionRoutes);
api.use('/inventory', inventoryRoutes);
api.use('/attendance', attendanceRoutes);
api.use('/messages', messageRoutes);
api.use('/notifications', notificationRoutes);

api.use('/customers', createCollectionRouter('customers', 'customers'));
api.use('/services', createCollectionRouter('services', 'services'));
api.use('/plans', createCollectionRouter('plans', 'services'));
api.use('/garments', createCollectionRouter('garments', 'services'));
api.use('/addons', createCollectionRouter('addons', 'services'));
api.use('/coupons', createCollectionRouter('coupons', 'services'));
api.use('/expenses', createCollectionRouter('expenses', 'expenses'));
api.use('/tasks', createCollectionRouter('tasks', 'tasks'));
api.use('/pickupRequests', createCollectionRouter('pickupRequests', 'customers'));

// Unknown API route -> JSON 404 instead of the SPA fallback.
api.use((req, _res, next) => {
  next(ApiError.notFound(`No API route for ${req.method} ${req.originalUrl}.`));
});

export default api;
