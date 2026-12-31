import { describe, expect, it } from 'vitest';

import {
  ERROR_CATALOGUE,
  type ErrorCode,
  isRetryableRejection,
  isSyncEntity,
  SYNC_ENTITIES,
  SyncMergeClass,
  SyncOpStatus,
  SyncOpType,
} from '../src';

describe('sync protocol constants (SyncProtocol §3–§6)', () => {
  it('names the op types and results of the protocol', () => {
    expect(Object.keys(SyncOpType)).toEqual(['INSERT', 'UPSERT', 'UPDATE', 'DELETE', 'ACTION']);
    expect(Object.keys(SyncOpStatus)).toEqual([
      'APPLIED',
      'DUPLICATE',
      'MERGED',
      'CONFLICT_FLAGGED',
      'REJECTED',
    ]);
  });

  it('gives every entity a known merge class', () => {
    for (const c of Object.values(SYNC_ENTITIES)) expect(SyncMergeClass[c]).toBe(c);
    expect(isSyncEntity('daily_record')).toBe(true);
    expect(SYNC_ENTITIES.schedule_task).toBe('STATE');
    for (const other of ['toString', 'expense', '', null, 1]) expect(isSyncEntity(other)).toBe(false);
  });

  it('lets a device retry only what may succeed later', () => {
    const retryable = (Object.keys(ERROR_CATALOGUE) as ErrorCode[]).filter(isRetryableRejection);
    expect(retryable.sort()).toEqual(['PARENT_MISSING', 'RATE_LIMITED', 'TEMPORARY_UNAVAILABLE']);
  });
});
