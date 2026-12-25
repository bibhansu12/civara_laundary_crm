import { Router } from 'express';
import config from '../config/index.js';
import { createRateLimiter } from '../middlewares/rateLimit.js';
import { submitWebsiteRequest } from '../services/pickupRequestService.js';

const router = Router();

/** Keep the open form from being used to flood the shop. */
const websiteLimiter = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  max: config.websiteMaxRequests,
  keyPrefix: 'website-pickup',
  message: 'Too many pickup requests from this connection. Please wait a few minutes, or message us on WhatsApp.',
});

// Pickup request from the website's "Book a Doorstep Pickup" form. No sign-in.
router.post('/pickup-requests', websiteLimiter, async (req, res, next) => {
  try {
    // Hidden "company" field: people never fill it, simple bots do. Pretend it worked.
    if (req.body && typeof req.body === 'object' && String(req.body.company ?? '').trim()) {
      return res.status(201).json({ ok: true });
    }
    return res.status(201).json(await submitWebsiteRequest(req.body));
  } catch (err) {
    return next(err);
  }
});

export default router;
