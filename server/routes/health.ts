import type express from 'express';

export interface ProviderStatusConfig {
  coarenaBaseUrl: string;
  groqBaseUrl: string;
  groqDefaultModel: string;
  geminiApiBase: string;
  geminiDefaultModel: string;
}

export function registerHealthRoutes(app: express.Express, cfg: ProviderStatusConfig): void {
  // Health check
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // Cloud Run and container probe endpoint
  app.get('/healthz', (_req, res) => {
    res.status(200).json({ ok: true, uptime: process.uptime() });
  });

  // Provider configuration status (exposes boolean flag only, never secrets)
  app.get('/api/providers/status', (_req, res) => {
    res.status(200).json({
      coarena: {
        baseUrl: cfg.coarenaBaseUrl,
      },
      groq: {
        baseUrl: cfg.groqBaseUrl,
        serverKeyConfigured: Boolean(process.env.GROQ_API_KEY?.trim()),
        defaultModel: cfg.groqDefaultModel,
      },
      gemini: {
        baseUrl: cfg.geminiApiBase,
        serverKeyConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
        defaultModel: cfg.geminiDefaultModel,
      },
      custom: {
        supportedFormats: ['openai', 'anthropic'],
      },
    });
  });
}
