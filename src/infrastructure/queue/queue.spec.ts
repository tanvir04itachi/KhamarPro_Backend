import { JobRegistry } from './job-registry.service';
import { errorLabel } from './worker-runner.service';

describe('JobRegistry', () => {
  it('runs the processor of the queue and refuses a second one', async () => {
    const jobs = new JobRegistry();
    const run = jest.fn(() => Promise.resolve());
    jobs.register('cleanup', run);
    await jobs.run('cleanup', {});
    expect(run).toHaveBeenCalledWith({});
    expect(jobs.queues()).toEqual(['cleanup']);
    expect(() => jobs.register('cleanup', run)).toThrow('Two processors');
    await expect(jobs.run('kpi-refresh', {})).rejects.toThrow('No processor');
  });
});

describe('errorLabel', () => {
  it('names the error without its text', () => {
    const coded = Object.assign(new Error('mobile 01712345678'), { code: 'P2002' });
    expect(errorLabel(coded)).toBe('Error P2002');
    expect(errorLabel(new TypeError('secret'))).toBe('TypeError');
    expect(errorLabel('secret')).toBe('Error');
  });
});
