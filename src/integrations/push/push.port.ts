export interface PushMessage {
  /** The Firebase token of one install. */
  readonly token: string;
  readonly title: string;
  readonly body: string;
  /** Ids for the app, so that a tap opens the right screen. */
  readonly data: Readonly<Record<string, string>>;
  /** Wakes a sleeping phone. */
  readonly urgent: boolean;
  /** A newer message with the same key replaces the older one on the phone. */
  readonly collapseKey: string;
}

export interface PushResult {
  readonly providerId: string;
}

/** The install is gone or belongs to another project: its token must not be used again. */
export const TOKEN_GONE = 'TOKEN_GONE';

/** Push messages (DetailedFolderArchitecture §6). Throws an IntegrationError. */
export interface PushPort {
  send(message: PushMessage): Promise<PushResult>;
}

export const PUSH_PORT = Symbol('PUSH_PORT');
