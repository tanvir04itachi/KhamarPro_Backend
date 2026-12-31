import { type AlertType } from '@prisma/client';

export interface ChannelChoice {
  readonly push: boolean;
  readonly sms: boolean;
}

/** What a person wants from a tenant. A type that is not named gets what the two switches say. */
export interface Preferences extends ChannelChoice {
  readonly types: Readonly<Partial<Record<AlertType, ChannelChoice>>>;
}

export const EVERYTHING: Preferences = { push: true, sms: true, types: {} };

/** A switch turns a channel off for every type. */
export function wants(p: Preferences, type: AlertType): ChannelChoice {
  const own = p.types[type] ?? EVERYTHING;
  return { push: p.push && own.push, sms: p.sms && own.sms };
}
