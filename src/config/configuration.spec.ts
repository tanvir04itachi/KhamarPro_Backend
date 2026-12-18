import { loadConfigOrExit } from './configuration';

const LOCAL = {
  APP_ENV: 'local',
  DATABASE_URL: 'postgresql://khamar_app:x@localhost:5432/khamarpro',
  REDIS_URL: 'redis://localhost:6379/0',
};

describe('loadConfigOrExit', () => {
  it('builds the typed config and appends the short git SHA to the version', () => {
    const config = loadConfigOrExit({ ...LOCAL, RENDER_GIT_COMMIT: '0123456789abcdef0123' }, '0.1.0');
    expect(config.version).toBe('0.1.0+0123456789ab');
    expect(config.appEnv).toBe('local');
    expect(config.database.replicaUrl).toBeUndefined();
  });

  it('prefers GIT_SHA over RENDER_GIT_COMMIT and uses the bare version without either', () => {
    expect(
      loadConfigOrExit({ ...LOCAL, GIT_SHA: 'aaaaaaaaaaaaaaaa', RENDER_GIT_COMMIT: 'b' }, '1.0.0').version,
    ).toBe('1.0.0+aaaaaaaaaaaa');
    expect(loadConfigOrExit(LOCAL, '1.0.0').version).toBe('1.0.0');
  });

  it('prints every problem and exits with code 1 on invalid env', () => {
    const stderr = jest.spyOn(process.stderr, 'write').mockImplementation(() => true);
    const exit = jest.fn((code: number): never => {
      throw new Error(`exit ${code}`);
    });
    // Missing variables are reported first; cross-field rules run once the basic shape is valid.
    expect(() => loadConfigOrExit({ APP_ENV: 'local' }, '0.1.0', exit)).toThrow('exit 1');
    expect(() =>
      loadConfigOrExit({ ...LOCAL, APP_ENV: 'prototype', OTP_DEV_FIXED: 'true' }, '0.1.0', exit),
    ).toThrow('exit 1');
    const output = stderr.mock.calls.map((c) => String(c[0])).join('');
    expect(output).toContain('KhamarPro cannot start');
    expect(output).toContain('DATABASE_URL');
    expect(output).toContain('OTP_DEV_FIXED');
    expect(output).toContain('CRON_SECRET');
    expect(output).toContain('OTP_MODE');
    stderr.mockRestore();
  });
});
