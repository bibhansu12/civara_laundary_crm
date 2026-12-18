import { ApiError } from '../utils/errors.js';

/** Run a validator on req.body; the cleaned value replaces req.body for the controller. */
export function validateBody(validator) {
  return (req, _res, next) => {
    try {
      req.body = validator(req.body);
      return next();
    } catch (err) {
      return next(err);
    }
  };
}

/** Run a validator on req.params/req.query and attach the cleaned value as req.valid. */
export function validateParams(validator) {
  return (req, _res, next) => {
    try {
      req.valid = validator(req.params, req.query);
      return next();
    } catch (err) {
      return next(err);
    }
  };
}

/** Wrap async controllers so rejected promises reach the error handler (Express 5 does this too, explicit is clearer). */
export function asyncHandler(fn) {
  return (req, res, next) => {
    try {
      Promise.resolve(fn(req, res, next)).catch(next);
    } catch (err) {
      next(err);
    }
  };
}

/** 404 for unknown API routes. */
export function apiNotFound(req, _res, next) {
  next(new ApiError(404, `No API route for ${req.method} ${req.originalUrl}.`));
}
