import { createSmsAdapter } from './sms.module';
import { FakeSmsAdapter } from './fake.adapter';
import { LogSmsAdapter } from './log.adapter';

describe('SMS adapters', () => {
  it('picks fake or log from SMS_PROVIDER and refuses providers that arrive at launch', () => {
    expect(createSmsAdapter('fake')).toBeInstanceOf(FakeSmsAdapter);
    expect(createSmsAdapter('log')).toBeInstanceOf(LogSmsAdapter);
    expect(() => createSmsAdapter('sslwireless')).toThrow(/added at launch/);
    expect(() => createSmsAdapter('alphasms')).toThrow(/added at launch/);
  });

  it('the fake adapter keeps messages for tests', async () => {
    const sms = new FakeSmsAdapter();
    await sms.send({ to: '+8801712345678', text: 'one', purpose: 'OTP' });
    await sms.send({ to: '+8801712345678', text: 'two', purpose: 'OTP' });
    expect(sms.messages()).toHaveLength(2);
    expect(sms.lastTo('+8801712345678')?.text).toBe('two');
    expect(sms.lastTo('+8801900000000')).toBeUndefined();
  });
});
