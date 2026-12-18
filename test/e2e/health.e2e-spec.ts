import { type NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';

import { createTestApp } from '../helpers/app';

describe('GET /api/v1/health', () => {
  let app: NestExpressApplication;

  afterEach(async () => {
    await app.close();
  });

  it('returns 200 with version, env, pdfRenderer and otpMode inside the envelope', async () => {
    ({ app } = await createTestApp());
    const res = await request(app.getHttpServer()).get('/api/v1/health').expect(200);
    expect(res.body).toEqual({
      data: {
        status: 'ok',
        version: '0.0.0-test',
        env: 'test',
        pdfRenderer: 'client',
        otpMode: 'sms',
        checks: { database: 'up', redis: 'up' },
      },
    });
    expect(res.headers['x-request-id']).toMatch(/^req_[0-9a-f-]{36}$/);
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('returns 503 SERVICE_UNAVAILABLE naming the failed check', async () => {
    ({ app } = await createTestApp({
      healthChecks: [
        { name: 'database', check: () => Promise.reject(new Error('connect ECONNREFUSED 10.0.0.5:5432')) },
        { name: 'redis', check: () => Promise.resolve() },
      ],
    }));
    const res = await request(app.getHttpServer())
      .get('/api/v1/ready')
      .set('X-Request-Id', 'abc-123')
      .expect(503);
    expect(res.body.error).toMatchObject({
      code: 'SERVICE_UNAVAILABLE',
      details: [{ field: 'database', issue: 'down' }],
      requestId: 'abc-123',
    });
    expect(typeof res.body.error.message).toBe('string');
    expect(typeof res.body.error.messageEn).toBe('string');
    expect(JSON.stringify(res.body)).not.toContain('ECONNREFUSED');
    expect(res.headers['x-request-id']).toBe('abc-123');
  });
});

describe('error envelope and docs', () => {
  let app: NestExpressApplication;

  afterEach(async () => {
    await app.close();
  });

  it('answers an unknown route with 404 NOT_FOUND in the APIEndpoint §2 envelope', async () => {
    ({ app } = await createTestApp());
    const res = await request(app.getHttpServer())
      .get('/api/v1/does-not-exist')
      .set('Accept-Language', 'en')
      .expect(404);
    expect(Object.keys(res.body.error).sort()).toEqual([
      'code',
      'details',
      'message',
      'messageEn',
      'requestId',
    ]);
    expect(res.body.error.code).toBe('NOT_FOUND');
    expect(res.body.error.message).toBe(res.body.error.messageEn);
  });

  it('answers malformed JSON with 400 VALIDATION_FAILED', async () => {
    ({ app } = await createTestApp());
    const res = await request(app.getHttpServer())
      .post('/api/v1/health')
      .set('Content-Type', 'application/json')
      .send('{"broken":')
      .expect(400);
    expect(res.body.error.code).toBe('VALIDATION_FAILED');
  });

  it('serves the OpenAPI document when EXPOSE_OPENAPI=true', async () => {
    ({ app } = await createTestApp());
    const res = await request(app.getHttpServer()).get('/api/v1/openapi.json').expect(200);
    expect(res.body.openapi).toMatch(/^3\./);
    expect(Object.keys(res.body.paths)).toEqual(expect.arrayContaining(['/api/v1/health', '/api/v1/ready']));
  });

  it('hides the OpenAPI document when EXPOSE_OPENAPI=false', async () => {
    ({ app } = await createTestApp({ env: { EXPOSE_OPENAPI: 'false' } }));
    await request(app.getHttpServer()).get('/api/v1/openapi.json').expect(404);
  });
});
