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

          // Check file permission mode 0600 on disk
          if (fs.existsSync(ledgerFile)) {
            const mode = fs.statSync(ledgerFile).mode & 0o777;
            assert.equal(mode, 0o600);
          }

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
