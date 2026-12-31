/** An error of an outside service, without its text: that may hold data (BackgroundJobsAndIntegrations §9). */
export class IntegrationError extends Error {
  constructor(
    readonly provider: string,
    readonly code: string,
    /** Whether trying again later can help. */
    readonly retryable: boolean,
  ) {
    super(`${provider}: ${code}`);
    this.name = 'IntegrationError';
  }
}
