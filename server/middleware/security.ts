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

export function createApiRateLimiter(
  maxPerMinute: number,
  options?: {
    windowMs?: number;
    nowFn?: () => number;
    buckets?: Map<string, { count: number; resetAt: number }>;
  }
) {
  const windowMs = options?.windowMs ?? API_RATE_WINDOW_MS;
  const nowFn = options?.nowFn ?? (() => Date.now());
  const buckets = options?.buckets ?? apiRateBuckets;
  return (req: express.Request, res: express.Response, next: express.NextFunction): void => {
    const ip = (req.ip || req.socket?.remoteAddress || 'local').slice(0, 64);
    const key = `${ip}:${req.baseUrl || req.path.split('/').slice(0, 3).join('/')}`;
    const now = nowFn();
    if (buckets.size > 500) {
      for (const [k, v] of buckets.entries()) {
        if (v.resetAt <= now) buckets.delete(k);
      }
    }
    const existing = buckets.get(key);
    if (!existing || existing.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + windowMs });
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
