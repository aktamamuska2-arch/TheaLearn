import type express from 'express';

const API_RATE_WINDOW_MS = 60_000;
const apiRateBuckets = new Map<string, { count: number; resetAt: number }>();

export function securityHeadersMiddleware(
  _req: express.Request,
  res: express.Response,
  next: express.NextFunction
): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  // Restrict browser features while keeping iframe embedding compatible with preview environments
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
}

export function createApiRateLimiter(maxPerMinute: number) {
  return (req: express.Request, res: express.Response, next: express.NextFunction): void => {
    const ip = (req.ip || req.socket?.remoteAddress || 'local').slice(0, 64);
    const key = `${ip}:${req.baseUrl || req.path.split('/').slice(0, 3).join('/')}`;
    const now = Date.now();
    if (apiRateBuckets.size > 500) {
      for (const [k, v] of apiRateBuckets.entries()) {
        if (v.resetAt <= now) apiRateBuckets.delete(k);
      }
    }
    const existing = apiRateBuckets.get(key);
    if (!existing || existing.resetAt <= now) {
      apiRateBuckets.set(key, { count: 1, resetAt: now + API_RATE_WINDOW_MS });
      next();
      return;
    }
    if (existing.count >= maxPerMinute) {
      const retrySec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retrySec));
      res.status(429).json({
        error: {
          message: `Terlalu banyak permintaan ke server (${retrySec} dtk). Coba sebentar lagi.`,
          code: 'local_rate_limited',
        },
      });
      return;
    }
    existing.count += 1;
    next();
  };
}
