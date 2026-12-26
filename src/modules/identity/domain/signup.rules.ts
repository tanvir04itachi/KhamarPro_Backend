import { type Role, type TenantType } from '@prisma/client';

/**
 * The data-ownership statement version the apps show at signup (FR-TEN-08, frame M-115). A signup must
 * accept exactly this version; change it together with the statement text in the web and mobile apps.
 */
export const DATA_OWNERSHIP_VERSION = '2026-12-01';

/** Tenant types a person can create by signing up (APIEndpoint §3.3). */
export const SIGNUP_TENANT_TYPES = ['FARM', 'DEALER', 'PROGRAMME'] as const satisfies readonly TenantType[];
export type SignupTenantType = (typeof SIGNUP_TENANT_TYPES)[number];

/** The role of the person who creates the tenant (SecurityAndAccessControl §3.2–3.3). */
export function founderRole(type: SignupTenantType): Role {
  switch (type) {
    case 'FARM':
      return 'OWNER';
    case 'DEALER':
      return 'DEALER_ADMIN';
    case 'PROGRAMME':
      return 'PROGRAMME_MANAGER';
  }
}
