import { type ExpenseCategory } from '@prisma/client';

import { type Text } from '../../../common/i18n/format';

export const CATEGORY_NAMES: Readonly<Record<ExpenseCategory, Text>> = {
  DOC: { bn: 'বাচ্চা', en: 'Chicks' },
  FINGERLING: { bn: 'পোনা', en: 'Fingerlings' },
  FEED: { bn: 'ফিড', en: 'Feed' },
  MEDICINE: { bn: 'ওষুধ', en: 'Medicine' },
  VACCINE: { bn: 'টিকা', en: 'Vaccines' },
  LABOUR: { bn: 'শ্রম', en: 'Labour' },
  ELECTRICITY: { bn: 'বিদ্যুৎ', en: 'Electricity' },
  FUEL: { bn: 'জ্বালানি', en: 'Fuel' },
  WATER: { bn: 'পানি', en: 'Water' },
  LIME_FERTILIZER: { bn: 'চুন ও সার', en: 'Lime and fertilizer' },
  LITTER: { bn: 'লিটার', en: 'Litter' },
  LEASE: { bn: 'লিজ বা ভাড়া', en: 'Lease or rent' },
  REPAIR: { bn: 'মেরামত', en: 'Repairs' },
  TRANSPORT: { bn: 'পরিবহন', en: 'Transport' },
  INSURANCE: { bn: 'বিমা', en: 'Insurance' },
  INTEREST: { bn: 'সুদ', en: 'Interest' },
  OTHER: { bn: 'অন্যান্য', en: 'Other' },
};
