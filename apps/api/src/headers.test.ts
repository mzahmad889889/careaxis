import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp, SECURITY_HEADERS } from './app.js';

describe('security headers', () => {
  const env = process.env.NODE_ENV;
  afterEach(() => { process.env.NODE_ENV = env; });

  it('sends the security headers on API, health and unauthenticated responses', async () => {
    const app = createApp();
    for (const path of ['/health', '/api/config', '/api/patients']) {
      const res = await request(app).get(path);
      for (const [name, value] of Object.entries(SECURITY_HEADERS)) expect(res.headers[name.toLowerCase()]).toBe(value);
      expect(res.headers['strict-transport-security']).toBeUndefined();
    }
  });

  it('blocks framing by other sites and scripts from other origins', () => {
    const csp = SECURITY_HEADERS['Content-Security-Policy'];
    expect(csp).toContain("frame-ancestors 'self'");
    expect(csp).toContain("script-src 'self'");
    expect(csp).not.toMatch(/script-src[^;]*unsafe/);
    expect(SECURITY_HEADERS['X-Frame-Options']).toBe('SAMEORIGIN');
  });

  it('adds HSTS in production', async () => {
    process.env.NODE_ENV = 'production';
    const res = await request(createApp()).get('/health');
    expect(res.headers['strict-transport-security']).toBe('max-age=15552000');
  });
});
