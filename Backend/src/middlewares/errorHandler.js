import { ApiError } from '../utils/errors.js';

/** Central error handler: every error leaves the API as JSON `{ message }`. */
export function errorHandler(err, req, res, _next) {
  if (res.headersSent) return;

  let status = 500;
  let message = 'Something went wrong on the server.';

  if (err instanceof ApiError) {
    status = err.status;
    message = err.message;
  } else if (err?.type === 'entity.parse.failed' || (err instanceof SyntaxError && 'body' in err)) {
    status = 400;
    message = 'Request body is not valid JSON.';
  } else if (err?.type === 'entity.too.large') {
    status = 413;
    message = 'Request body is too large.';
  } else {
    console.error('[error]', req.method, req.originalUrl, err);
  }

  res.status(status).json({ message });
}
