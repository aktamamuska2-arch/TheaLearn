/// <reference types="node" />
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

import {
  createApiRateLimiter,
  securityHeadersMiddleware,
} from '../server/middleware/security.ts';
import { registerHealthRoutes } from '../server/routes/health.ts';
import { registerQuotaRoutes } from '../server/routes/quota.ts';
import {
  readTextWithLimit,
  sanitizeErrorPayload,
  sanitizePublicErrorMessage,
} from '../server/services/httpUtils.ts';
import { ServerQuotaLedger } from '../server/quotaLedger.ts';
import { isPrivateIpAddress, toSafeHttpUrl } from '../shared/safeUrl.ts';

async function withTestServer(
  setup: (app: express.Express) => void,
  fn: (baseUrl: string) => Promise<void>
): Promise<void> {
  const app = express();
  app.use(securityHeadersMiddleware);
  app.use(express.json());
  setup(app);
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;
  try {
    await fn(baseUrl);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

describe('Phase 2 Backend Modular Integration Tests', () => {
  it('serves health, healthz, and secret-free provider status with security headers', async () => {
    await withTestServer(
      (app) => {
        registerHealthRoutes(app, {
          coarenaBaseUrl: 'https://api.coarena.test/v1',
          groqBaseUrl: 'https://api.groq.test/v1',
          groqDefaultModel: 'llama-3.3-70b',
          geminiApiBase: 'https://generativelanguage.googleapis.com',
          geminiDefaultModel: 'gemini-3-8-flash',
        });
      },
      async (baseUrl) => {
        const res = await fetch(`${baseUrl}/api/health`);
        assert.equal(res.status, 200);
        assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
        assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
        assert.deepEqual(await res.json(), { ok: true });

        const healthz = await fetch(`${baseUrl}/healthz`);
        assert.equal(healthz.status, 200);
        const hJson = (await healthz.json()) as { ok: boolean; uptime: number };
        assert.equal(hJson.ok, true);
        assert.equal(typeof hJson.uptime, 'number');

        const statusRes = await fetch(`${baseUrl}/api/providers/status`);
        assert.equal(statusRes.status, 200);
        const statusJson = (await statusRes.json()) as Record<string, Record<string, unknown>>;
        assert.equal(typeof statusJson.groq.serverKeyConfigured, 'boolean');
        assert.equal(typeof statusJson.gemini.serverKeyConfigured, 'boolean');
      }
    );
  });

  it('validates quota routes and executes full reserve -> dispatch -> settle lifecycle', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'thealearn-ledger-test-'));
    const ledgerFile = path.join(tmpDir, 'ledger.json');
    const ledger = new ServerQuotaLedger(ledgerFile);
    try {
      await withTestServer(
        (app) => {
          registerQuotaRoutes(app, ledger as unknown as Parameters<typeof registerQuotaRoutes>[1]);
        },
        async (baseUrl) => {
          // Validation rejection
          const bad = await fetch(`${baseUrl}/api/gemini/quota/reserve`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({}),
          });
          assert.equal(bad.status, 400);

          // Reserve
          const rsv = await fetch(`${baseUrl}/api/gemini/quota/reserve`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              projectId: 'proj-test',
              modelId: 'gemini-3-8-flash',
              slotIndex: 1,
              leaseId: 'lease-http-1',
              inputEstimated: 100,
            }),
          });
          assert.equal(rsv.status, 200);
          const rsvJson = (await rsv.json()) as { ok: boolean };
          assert.equal(rsvJson.ok, true);

          // Dispatch
          const dsp = await fetch(`${baseUrl}/api/gemini/quota/dispatch`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              projectId: 'proj-test',
              modelId: 'gemini-3-8-flash',
              slotIndex: 1,
              leaseId: 'lease-http-1',
            }),
          });
          assert.equal(dsp.status, 200);

          // Settle
          const stl = await fetch(`${baseUrl}/api/gemini/quota/settle`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              projectId: 'proj-test',
              modelId: 'gemini-3-8-flash',
              slotIndex: 1,
              leaseId: 'lease-http-1',
              outcome: 'success',
            }),
          });
          assert.equal(stl.status, 200);

          // File MUST exist after lifecycle operations; never silently skip permission check
          assert.equal(fs.existsSync(ledgerFile), true, 'Quota ledger file must be persisted on disk');
          const mode = fs.statSync(ledgerFile).mode & 0o777;
          assert.equal(mode, 0o600, `Expected quota ledger mode 0600, got ${mode.toString(8)}`);

          // State check
          const st = await fetch(`${baseUrl}/api/gemini/quota/state`);
          assert.equal(st.status, 200);
        }
      );
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('enforces API rate limiting and bounded upstream response reading', async () => {
    await withTestServer(
      (app) => {
        app.use('/api/limited', createApiRateLimiter(2));
        app.get('/api/limited/ping', (_req, res) => res.json({ ok: true }));
      },
      async (baseUrl) => {
        assert.equal((await fetch(`${baseUrl}/api/limited/ping`)).status, 200);
        assert.equal((await fetch(`${baseUrl}/api/limited/ping`)).status, 200);
        const limited = await fetch(`${baseUrl}/api/limited/ping`);
        assert.equal(limited.status, 429);
        assert.ok(Number(limited.headers.get('retry-after')) >= 1);
      }
    );

    // Bounded stream reader truncates oversized bodies without allocating the whole stream
    let cancelled = false;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.enqueue(new Uint8Array(1024).fill(65));
      },
      cancel() {
        cancelled = true;
      },
    });
    const fakeRes = new Response(stream, { status: 200 });
    const text = await readTextWithLimit(fakeRes, 2500);
    assert.equal(text.length, 2500);
    assert.equal(cancelled, true);
  });

  it('redacts secrets in errors and blocks private/SSRF URLs and IPs', () => {
    const leaked = 'Upstream failed for key sk-1234567890abcdef and AIzaSyDummySecretKey123';
    const clean = sanitizePublicErrorMessage(leaked);
    assert.equal(clean.includes('sk-1234567890abcdef'), false);
    assert.equal(clean.includes('AIzaSyDummySecretKey123'), false);
    assert.ok(clean.includes('[redacted]'));

    const payload = sanitizeErrorPayload({ error: { message: 'bad gsk_abcdef123456' } }) as {
      error: { message: string };
    };
    assert.equal(payload.error.message.includes('gsk_abcdef123456'), false);

    assert.equal(isPrivateIpAddress('127.0.0.1'), true);
    assert.equal(isPrivateIpAddress('::ffff:7f00:1'), true);
    assert.equal(isPrivateIpAddress('169.254.169.254'), true);
    assert.equal(isPrivateIpAddress('10.0.0.1'), true);
    assert.equal(isPrivateIpAddress('8.8.8.8'), false);
    assert.equal(toSafeHttpUrl('javascript:alert(1)'), null);
    assert.equal(toSafeHttpUrl('https://example.com/guide'), 'https://example.com/guide');
  });
});

import multer from 'multer';
import {
  assertPublicHttpUrl,
  canAccessPrivilegedQuotaRoute,
  isLoopbackAddress,
  resolveServerHost,
  resolveTrustProxy,
  safeFetchWithRedirects,
} from '../server/services/securityGuards.ts';
import { readStreamWithLimit } from '../server/services/httpUtils.ts';

describe('Prompt 3 Final Stabilization Security & Integration Tests', () => {
  it('resolves safe loopback default host, explicit override, managed preview, and trust proxy', () => {
    assert.deepEqual(resolveServerHost({}), { host: '127.0.0.1', mode: 'local_loopback' });
    assert.deepEqual(resolveServerHost({ THEALEARN_HOST: '0.0.0.0' }), {
      host: '0.0.0.0',
      mode: 'explicit',
    });
    assert.deepEqual(resolveServerHost({ K_SERVICE: 'ais-dev-preview' }), {
      host: '0.0.0.0',
      mode: 'managed_preview',
    });
    assert.equal(resolveTrustProxy({}), false);
    assert.equal(resolveTrustProxy({ THEALEARN_TRUST_PROXY: 'false' }), false);
    assert.equal(resolveTrustProxy({ THEALEARN_TRUST_PROXY: '1' }), 1);
    assert.equal(resolveTrustProxy({ THEALEARN_TRUST_PROXY: 'true' }), 1);
    assert.equal(isLoopbackAddress('127.0.0.1'), true);
    assert.equal(isLoopbackAddress('::1'), true);
    assert.equal(isLoopbackAddress('::ffff:127.0.0.1'), true);
    assert.equal(isLoopbackAddress('203.0.113.5'), false);
  });

  it('guards privileged quota admin endpoints against non-loopback remote clients', () => {
    assert.equal(
      canAccessPrivilegedQuotaRoute(
        { socket: { remoteAddress: '127.0.0.1' }, ip: '127.0.0.1' } as unknown as express.Request,
        {}
      ),
      true
    );
    assert.equal(
      canAccessPrivilegedQuotaRoute(
        { socket: { remoteAddress: '203.0.113.9' }, ip: '203.0.113.9' } as unknown as express.Request,
        {}
      ),
      false
    );
    assert.equal(
      canAccessPrivilegedQuotaRoute(
        { socket: { remoteAddress: '203.0.113.9' }, ip: '203.0.113.9' } as unknown as express.Request,
        { THEALEARN_ALLOW_REMOTE_QUOTA_ADMIN: 'true' }
      ),
      true
    );
  });

  it('blocks SSRF targets, redirect chains to private IPs, DNS failures, and invalid schemes', async () => {
    const blockedUrls = [
      'http://127.0.0.1:8080/admin',
      'http://10.0.0.2/internal',
      'http://192.168.1.1/router',
      'http://169.254.169.254/latest/meta-data/',
      'http://[::1]/secret',
      'http://[::ffff:127.0.0.1]/secret',
      'file:///etc/passwd',
      'ftp://example.com/file',
      'http://user:pass@example.com/',
    ];
    for (const url of blockedUrls) {
      await assert.rejects(() => assertPublicHttpUrl(url));
    }

    // DNS failure rejected
    await assert.rejects(
      () =>
        assertPublicHttpUrl('https://nonexistent.example', async () => {
          throw new Error('ENOTFOUND');
        }),
      /tidak dapat di-resolve/i
    );

    // DNS returning private IP rejected
    await assert.rejects(
      () =>
        assertPublicHttpUrl('https://rebind.example', async () => [
          { address: '169.254.169.254', family: 4 },
        ]),
      /internal|diblokir/i
    );

    // Redirect from public host to private IP blocked
    await assert.rejects(
      () =>
        safeFetchWithRedirects('https://public.example/start', {
          lookupFn: async () => [{ address: '93.184.216.34', family: 4 }],
          fetchFn: async () =>
            new Response(null, {
              status: 302,
              headers: { Location: 'http://169.254.169.254/latest/meta-data/' },
            }),
        }),
      /privat|loopback|diblokir/i
    );

    // Excessive redirect chain blocked
    await assert.rejects(
      () =>
        safeFetchWithRedirects('https://public.example/loop', {
          maxRedirects: 2,
          lookupFn: async () => [{ address: '93.184.216.34', family: 4 }],
          fetchFn: async () =>
            new Response(null, {
              status: 302,
              headers: { Location: 'https://public.example/next' },
            }),
        }),
      /Terlalu banyak redirect/i
    );

    // Safe public redirect succeeds
    let calls = 0;
    const ok = await safeFetchWithRedirects('https://public.example/start', {
      lookupFn: async () => [{ address: '93.184.216.34', family: 4 }],
      fetchFn: async (input) => {
        calls++;
        if (String(input).includes('/start')) {
          return new Response(null, { status: 302, headers: { Location: 'https://public.example/final' } });
        }
        return new Response('<html><body>ok</body></html>', {
          status: 200,
          headers: { 'content-type': 'text/html' },
        });
      },
    });
    assert.equal(calls, 2);
    assert.equal(ok.finalUrl, 'https://public.example/final');
    assert.equal(ok.buffer.toString('utf-8'), '<html><body>ok</body></html>');
  });

  it('bounds upstream reads across exact, misleading Content-Length, empty, and missing body cases', async () => {
    // Below limit
    assert.equal((await readStreamWithLimit(new Response('hello'), 10)).toString('utf-8'), 'hello');
    // Exact limit
    assert.equal((await readStreamWithLimit(new Response('12345'), 5)).toString('utf-8'), '12345');
    // Empty
    assert.equal((await readStreamWithLimit(new Response(''), 10)).byteLength, 0);
    // Missing body with misleading oversized Content-Length header
    const noBodyOversized = {
      body: null,
      headers: new Headers({ 'content-length': '99999' }),
      arrayBuffer: async () => {
        throw new Error('Should not allocate arrayBuffer when Content-Length exceeds limit');
      },
    } as unknown as Response;
    await assert.rejects(() => readStreamWithLimit(noBodyOversized, 100), /batas maksimum/i);

    // Chunked stream with misleading small Content-Length header still capped on actual bytes
    let cancelled = false;
    const lyingStream = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.enqueue(new Uint8Array(64).fill(90));
      },
      cancel() {
        cancelled = true;
      },
    });
    const lyingRes = new Response(lyingStream, {
      status: 200,
      headers: { 'content-length': '10' },
    });
    const truncated = await readTextWithLimit(lyingRes, 100);
    assert.equal(truncated.length, 100);
    assert.equal(cancelled, true);
    assert.throws(() => JSON.parse(truncated));
  });

  it('resets rate limit buckets after window expiry and isolates clients', async () => {
    let fakeNow = 1_000_000;
    const buckets = new Map<string, { count: number; resetAt: number }>();
    await withTestServer(
      (app) => {
        app.set('trust proxy', 1);
        app.use(
          '/api/rl',
          createApiRateLimiter(2, {
            windowMs: 5000,
            nowFn: () => fakeNow,
            buckets,
          })
        );
        app.get('/api/rl/test', (_req, res) => res.json({ ok: true }));
      },
      async (baseUrl) => {
        const clientA = { 'X-Forwarded-For': '198.51.100.10' };
        const clientB = { 'X-Forwarded-For': '198.51.100.20' };
        assert.equal((await fetch(`${baseUrl}/api/rl/test`, { headers: clientA })).status, 200);
        assert.equal((await fetch(`${baseUrl}/api/rl/test`, { headers: clientA })).status, 200);
        assert.equal((await fetch(`${baseUrl}/api/rl/test`, { headers: clientA })).status, 429);
        // Client B unaffected
        assert.equal((await fetch(`${baseUrl}/api/rl/test`, { headers: clientB })).status, 200);
        // After window expires, Client A allowed again
        fakeNow += 6000;
        assert.equal((await fetch(`${baseUrl}/api/rl/test`, { headers: clientA })).status, 200);
      }
    );
  });

  it('rejects oversized and unsupported file uploads with JSON error shapes', async () => {
    const upload = multer({
      storage: multer.memoryStorage(),
      limits: { fileSize: 1024 },
    });
    await withTestServer(
      (app) => {
        app.post('/api/extract/file', upload.single('file'), (req, res) => {
          if (!req.file) {
            res.status(400).json({ error: 'No file uploaded' });
            return;
          }
          const ext = path.extname(req.file.originalname).toLowerCase();
          if (!['.txt', '.md', '.pdf', '.docx'].includes(ext)) {
            res.status(415).json({ error: 'Unsupported format' });
            return;
          }
          res.json({ ok: true, size: req.file.size });
        });
        app.use('/api', (err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
          const e = err as { code?: string };
          if (e?.code === 'LIMIT_FILE_SIZE') {
            res.status(413).json({ error: 'File too large', code: e.code });
            return;
          }
          res.status(500).json({ error: 'Internal error' });
        });
      },
      async (baseUrl) => {
        const emptyRes = await fetch(`${baseUrl}/api/extract/file`, { method: 'POST' });
        assert.equal(emptyRes.status, 400);

        const badForm = new FormData();
        badForm.append('file', new Blob(['binary'], { type: 'application/x-msdownload' }), 'malware.exe');
        const badRes = await fetch(`${baseUrl}/api/extract/file`, { method: 'POST', body: badForm });
        assert.equal(badRes.status, 415);

        const bigForm = new FormData();
        bigForm.append('file', new Blob([new Uint8Array(2048).fill(65)], { type: 'text/plain' }), 'big.txt');
        const bigRes = await fetch(`${baseUrl}/api/extract/file`, { method: 'POST', body: bigForm });
        assert.equal(bigRes.status, 413);
        const bigJson = (await bigRes.json()) as { code?: string };
        assert.equal(bigJson.code, 'LIMIT_FILE_SIZE');
      }
    );
  });
});
