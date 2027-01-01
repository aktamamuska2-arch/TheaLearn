import type express from 'express';
import { sharedServerQuotaLedger } from '../quotaLedger.ts';
import { canAccessPrivilegedQuotaRoute } from '../services/securityGuards.ts';

const VALID_SETTLE_OUTCOMES = new Set([
  'success',
  'failed',
  'aborted_before_dispatch',
  'aborted_after_dispatch',
  'uncertain',
]);

export function registerQuotaRoutes(
  app: express.Express,
  ledger: typeof sharedServerQuotaLedger = sharedServerQuotaLedger
): void {
  // Shared backend Gemini quota ledger (strictly secret-free metadata only)
  app.get('/api/gemini/quota/state', async (_req, res) => {
    try {
      const state = await ledger.getState();
      res.status(200).json(state);
    } catch {
      res.status(500).json({ error: { message: 'Failed to read quota ledger state.' } });
    }
  });

  app.post('/api/gemini/quota/reserve', async (req, res) => {
    const body = req.body;
    if (!body || typeof body !== 'object' || typeof body.modelId !== 'string') {
      res.status(400).json({ error: { message: 'modelId is required.' } });
      return;
    }
    try {
      const result = await ledger.reserve({
        projectId: typeof body.projectId === 'string' ? body.projectId : '',
        modelId: body.modelId,
        slotIndex: typeof body.slotIndex === 'number' ? body.slotIndex : undefined,
        leaseId: typeof body.leaseId === 'string' ? body.leaseId : undefined,
        inputEstimated: typeof body.inputEstimated === 'number' ? body.inputEstimated : undefined,
      });
      res.status(result.ok ? 200 : result.httpStatus || 429).json(result);
    } catch {
      res.status(500).json({ error: { message: 'Failed to reserve quota bucket.' } });
    }
  });

  app.post('/api/gemini/quota/dispatch', async (req, res) => {
    const body = req.body;
    if (!body || typeof body !== 'object' || typeof body.modelId !== 'string' || typeof body.leaseId !== 'string') {
      res.status(400).json({ error: { message: 'modelId and leaseId are required.' } });
      return;
    }
    try {
      const result = await ledger.dispatch({
        projectId: typeof body.projectId === 'string' ? body.projectId : '',
        modelId: body.modelId,
        slotIndex: typeof body.slotIndex === 'number' ? body.slotIndex : undefined,
        leaseId: body.leaseId,
        inputEstimated: typeof body.inputEstimated === 'number' ? body.inputEstimated : undefined,
      });
      res.status(result.ok ? 200 : result.httpStatus || 400).json(result);
    } catch {
      res.status(500).json({ error: { message: 'Failed to mark quota dispatch.' } });
    }
  });

  app.post('/api/gemini/quota/release', async (req, res) => {
    const body = req.body;
    if (!body || typeof body !== 'object' || typeof body.modelId !== 'string' || typeof body.leaseId !== 'string') {
      res.status(400).json({ error: { message: 'modelId and leaseId are required.' } });
      return;
    }
    try {
      const result = await ledger.release({
        projectId: typeof body.projectId === 'string' ? body.projectId : '',
        modelId: body.modelId,
        slotIndex: typeof body.slotIndex === 'number' ? body.slotIndex : undefined,
        leaseId: body.leaseId,
      });
      res.status(result.ok ? 200 : result.httpStatus || 409).json(result);
    } catch {
      res.status(500).json({ error: { message: 'Failed to release quota lease.' } });
    }
  });

  app.post('/api/gemini/quota/settle', async (req, res) => {
    const body = req.body;
    if (
      !body ||
      typeof body !== 'object' ||
      typeof body.modelId !== 'string' ||
      typeof body.leaseId !== 'string' ||
      !VALID_SETTLE_OUTCOMES.has(body.outcome)
    ) {
      res.status(400).json({ error: { message: 'modelId, leaseId, and valid outcome are required.' } });
      return;
    }
    try {
      const result = await ledger.settle({
        projectId: typeof body.projectId === 'string' ? body.projectId : '',
        modelId: body.modelId,
        slotIndex: typeof body.slotIndex === 'number' ? body.slotIndex : undefined,
        leaseId: body.leaseId,
        outcome: body.outcome,
        usage: body.usage,
        inputEstimated: typeof body.inputEstimated === 'number' ? body.inputEstimated : undefined,
        cooldownMs: typeof body.cooldownMs === 'number' ? body.cooldownMs : undefined,
        dailyExhausted: Boolean(body.dailyExhausted),
        errorMsg: typeof body.errorMsg === 'string' ? body.errorMsg : undefined,
        trace: body.trace && typeof body.trace === 'object' ? body.trace : undefined,
      });
      res.status(result.ok ? 200 : result.httpStatus || 400).json(result);
    } catch {
      res.status(500).json({ error: { message: 'Failed to settle quota lease.' } });
    }
  });

  app.post('/api/gemini/quota/capabilities', async (req, res) => {
    if (!canAccessPrivilegedQuotaRoute(req)) {
      res.status(403).json({
        error: {
          message: 'Pembaruan kapabilitas kuota hanya diizinkan dari akses lokal (loopback).',
          code: 'remote_quota_admin_blocked',
        },
      });
      return;
    }
    const body = req.body;
    if (!body || typeof body !== 'object' || typeof body.projectId !== 'string' || !Array.isArray(body.availableModels)) {
      res.status(400).json({ error: { message: 'projectId and availableModels array are required.' } });
      return;
    }
    try {
      const result = await ledger.updateCapabilities({
        projectId: body.projectId,
        availableModels: body.availableModels.slice(0, 200),
      });
      res.status(200).json(result);
    } catch {
      res.status(500).json({ error: { message: 'Failed to update model capabilities.' } });
    }
  });

  app.post('/api/gemini/quota/reset', async (req, res) => {
    if (!canAccessPrivilegedQuotaRoute(req)) {
      res.status(403).json({
        error: {
          message: 'Reset ledger kuota hanya diizinkan dari akses lokal (loopback).',
          code: 'remote_quota_admin_blocked',
        },
      });
      return;
    }
    try {
      const result = await ledger.reset();
      res.status(200).json(result);
    } catch {
      res.status(500).json({ error: { message: 'Failed to reset quota ledger.' } });
    }
  });
}
