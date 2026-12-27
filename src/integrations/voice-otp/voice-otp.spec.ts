import { FakeVoiceOtpAdapter } from './fake.adapter';

describe('FakeVoiceOtpAdapter', () => {
  it('records calls and places none', async () => {
    const voice = new FakeVoiceOtpAdapter();
    const result = await voice.call({ to: '+8801712345678', code: '482913', language: 'bn' });
    expect(result.providerId).toBe('fake-voice-1');
    expect(voice.calls()).toEqual([{ to: '+8801712345678', code: '482913', language: 'bn' }]);
  });
});
