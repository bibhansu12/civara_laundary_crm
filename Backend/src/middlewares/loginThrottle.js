import config from '../config/index.js';
import { createLoginThrottle, createRateLimiter } from './rateLimit.js';

/** Tracks wrong PINs per IP + staff id and locks out after too many failures. */
export const loginThrottle = createLoginThrottle({
  windowMs: config.loginWindowMs,
  max: config.loginMaxAttempts,
});

/** Public "Reset demo data" button on the login screen: keep it from being spammed. */
export const resetDemoLimiter = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  max: config.resetMaxRequests,
  keyPrefix: 'reset-demo',
  message: 'Too many demo resets. Please wait a few minutes and try again.',
});
