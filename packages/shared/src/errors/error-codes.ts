/**
 * Error codes, HTTP statuses and Bangla/English messages (APIEndpoint §2, Doc 1.2).
 * One copy for backend, web and Android. `message` in an error response is Bangla unless the
 * request asked for English; `messageEn` is always English.
 */
export interface ErrorDefinition {
  readonly httpStatus: number;
  readonly bn: string;
  readonly en: string;
}

function define<const T extends Record<string, ErrorDefinition>>(catalogue: T): Readonly<T> {
  return Object.freeze(catalogue);
}

export const ERROR_CATALOGUE = define({
  VALIDATION_FAILED: {
    httpStatus: 400,
    bn: 'দেওয়া তথ্যের কিছু অংশ সঠিক নয়। ঘরগুলো আবার দেখুন।',
    en: 'Some of the information is not valid. Please check the fields.',
  },
  UNAUTHENTICATED: { httpStatus: 401, bn: 'আবার লগইন করুন।', en: 'Please log in again.' },
  TOKEN_EXPIRED: {
    httpStatus: 401,
    bn: 'সেশনের মেয়াদ শেষ হয়েছে। আবার চেষ্টা করুন।',
    en: 'Your session has expired. Please try again.',
  },
  REFRESH_REUSED: {
    httpStatus: 401,
    bn: 'নিরাপত্তার জন্য সব ডিভাইস থেকে লগআউট করা হয়েছে। আবার লগইন করুন।',
    en: 'For your security, all devices were logged out. Please log in again.',
  },
  OTP_INVALID: { httpStatus: 400, bn: 'কোডটি সঠিক নয়।', en: 'The code is not correct.' },
  OTP_EXPIRED: {
    httpStatus: 400,
    bn: 'কোডের মেয়াদ শেষ হয়েছে। নতুন কোড নিন।',
    en: 'The code has expired. Please request a new one.',
  },
  ACCOUNT_LOCKED: {
    httpStatus: 423,
    bn: 'বারবার ভুল চেষ্টার কারণে অ্যাকাউন্টটি ১৫ মিনিটের জন্য বন্ধ আছে।',
    en: 'Too many failed attempts. The account is locked for 15 minutes.',
  },
  FORBIDDEN_ROLE: {
    httpStatus: 403,
    bn: 'এই কাজের অনুমতি আপনার নেই।',
    en: 'You do not have permission to do this.',
  },
  FORBIDDEN_FARM: {
    httpStatus: 403,
    bn: 'এই খামারে আপনার প্রবেশাধিকার নেই।',
    en: 'You do not have access to this farm.',
  },
  CONSENT_REQUIRED: {
    httpStatus: 403,
    bn: 'খামারির সম্মতি ছাড়া এই তথ্য দেখা যাবে না।',
    en: "This information needs the farmer's consent.",
  },
  CONSENT_REVOKED: {
    httpStatus: 410,
    bn: 'খামারি সম্মতি প্রত্যাহার করেছেন।',
    en: 'The farmer has withdrawn consent.',
  },
  PLAN_LIMIT_REACHED: {
    httpStatus: 402,
    bn: 'আপনার প্যাকেজের সীমা পূর্ণ হয়েছে। প্যাকেজ আপগ্রেড করুন।',
    en: "You have reached your plan's limit. Please upgrade.",
  },
  FEATURE_LOCKED: {
    httpStatus: 402,
    bn: 'এই সুবিধা আপনার প্যাকেজে নেই।',
    en: 'This feature is not included in your plan.',
  },
  SUBSCRIPTION_READ_ONLY: {
    httpStatus: 423,
    bn: 'সাবস্ক্রিপশনের মেয়াদ শেষ। তথ্য দেখা যাবে, কিন্তু নতুন তথ্য যোগ করা যাবে না।',
    en: 'Your subscription has expired. You can view your data but not add new records.',
  },
  PARENT_MISSING: {
    httpStatus: 409,
    bn: 'এই তথ্যের আগের অংশটি এখনও সার্ভারে পৌঁছায়নি। আবার চেষ্টা হবে।',
    en: 'Something this record depends on has not reached the server yet. It will be sent again.',
  },
  TEMPORARY_UNAVAILABLE: {
    httpStatus: 503,
    bn: 'এখন সংরক্ষণ করা যায়নি। একটু পরে আবার চেষ্টা হবে।',
    en: 'This could not be saved right now. It will be sent again shortly.',
  },
  NOT_FOUND: { httpStatus: 404, bn: 'খুঁজে পাওয়া যায়নি।', en: 'Not found.' },
  VERSION_CONFLICT: {
    httpStatus: 409,
    bn: 'অন্য কেউ এটি পরিবর্তন করেছেন। আবার খুলে চেষ্টা করুন।',
    en: 'Someone else changed this. Please reload and try again.',
  },
  DUPLICATE_CLIENT_ID: {
    httpStatus: 409,
    bn: 'একই আইডি দিয়ে ভিন্ন তথ্য আগেই পাঠানো হয়েছে।',
    en: 'A different record with the same ID was already sent.',
  },
  POPULATION_EXCEEDED: {
    httpStatus: 422,
    bn: 'মৃত্যুর সংখ্যা বর্তমান জীবিত সংখ্যার চেয়ে বেশি হতে পারে না।',
    en: 'Mortality cannot exceed the current population.',
  },
  UNIT_OCCUPIED: {
    httpStatus: 409,
    bn: 'এই শেড বা পুকুরে আগে থেকেই একটি চলমান ব্যাচ আছে।',
    en: 'This unit already has an active batch.',
  },
  BATCH_CLOSED: {
    httpStatus: 410,
    bn: 'ব্যাচটি বন্ধ হয়ে গেছে। পরিবর্তন করতে সমন্বয় এন্ট্রি দিন।',
    en: 'This batch is closed. Use an adjustment to make changes.',
  },
  BATCH_HAS_POPULATION: {
    httpStatus: 422,
    bn: 'জীবিত প্রাণী থাকা অবস্থায় ব্যাচ বন্ধ করা যাবে না।',
    en: 'A batch cannot be closed while live animals remain.',
  },
  BACKDATE_WINDOW_EXCEEDED: {
    httpStatus: 422,
    bn: 'পুরনো তারিখের হিসাবের জন্য ম্যানেজারের অনুমোদন লাগবে।',
    en: 'Entries for older dates need manager approval.',
  },
  INSUFFICIENT_STOCK: { httpStatus: 422, bn: 'মজুদে যথেষ্ট পরিমাণ নেই।', en: 'There is not enough stock.' },
  WITHDRAWAL_PERIOD_ACTIVE: {
    httpStatus: 422,
    bn: 'ওষুধ বিরতি চলছে। এই সময়ে বিক্রি করা যাবে না।',
    en: 'A medicine withdrawal period is active. The sale is blocked.',
  },
  WITHDRAWAL_NOT_VERIFIED: {
    httpStatus: 200,
    bn: 'এই ওষুধের বিরতিকাল যাচাই করা হয়নি। বিক্রির আগে ভেটের সাথে নিশ্চিত হোন।',
    en: "This product's withdrawal period is not verified. Confirm with a vet before selling.",
  },
  SHARES_NOT_100: {
    httpStatus: 422,
    bn: 'মালিকানার অংশ মোট ১০০% হতে হবে।',
    en: 'Ownership shares must total 100%.',
  },
  LEDGER_ENTRY_IMMUTABLE: {
    httpStatus: 409,
    bn: 'হিসাবের এন্ট্রি বদলানো বা মোছা যায় না। ভুল হলে বিপরীত এন্ট্রি দিন।',
    en: 'Ledger entries cannot be edited or deleted. Record a reversal instead.',
  },
  PRICE_INSUFFICIENT_REPORTS: {
    httpStatus: 200,
    bn: 'এখনও যথেষ্ট দামের তথ্য পাওয়া যায়নি।',
    en: 'There are not enough price reports yet.',
  },
  MEDIA_TYPE_NOT_ALLOWED: {
    httpStatus: 400,
    bn: 'এই ফাইলটি নেওয়া যাচ্ছে না। ছবি (JPG, PNG, WebP), ৩০ সেকেন্ডের ভিডিও (MP4) বা PDF দিন।',
    en: 'This file cannot be accepted. Use a photo (JPG, PNG, WebP), a 30-second video (MP4) or a PDF.',
  },
  UPGRADE_REQUIRED: { httpStatus: 426, bn: 'অ্যাপটি আপডেট করুন।', en: 'Please update the app.' },
  RATE_LIMITED: {
    httpStatus: 429,
    bn: 'অনেকবার চেষ্টা করা হয়েছে। একটু পরে আবার চেষ্টা করুন।',
    en: 'Too many requests. Please try again shortly.',
  },
  INTERNAL_ERROR: {
    httpStatus: 500,
    bn: 'কিছু একটা সমস্যা হয়েছে। আবার চেষ্টা করুন।',
    en: 'Something went wrong. Please try again.',
  },
  NOT_IMPLEMENTED: {
    httpStatus: 501,
    bn: 'এই সুবিধা এখনও চালু হয়নি।',
    en: 'This feature is not available yet.',
  },
  SERVICE_UNAVAILABLE: {
    httpStatus: 503,
    bn: 'সার্ভার এখন সাড়া দিচ্ছে না। একটু পরে চেষ্টা করুন।',
    en: 'The server is not available right now. Please try again shortly.',
  },
  PDF_RENDERER_DISABLED: {
    httpStatus: 501,
    bn: 'এখানে PDF তৈরি হয় না। প্রিন্টের সংস্করণ (HTML) ব্যবহার করুন।',
    en: 'PDF is not available here. Use the print (HTML) version.',
  },
});

export type ErrorCode = keyof typeof ERROR_CATALOGUE;

/** ErrorCode.X === 'X', for call sites that prefer a namespaced constant. */
export const ErrorCode = Object.freeze(
  Object.fromEntries(Object.keys(ERROR_CATALOGUE).map((k) => [k, k])) as { readonly [K in ErrorCode]: K },
);

/** Non-blocking warning codes returned in `warnings` (APIEndpoint §2). */
export const WARNING_CATALOGUE = Object.freeze({
  LATE_ENTRY: {
    bn: 'এটি পুরনো তারিখের এন্ট্রি; ম্যানেজারের অনুমোদনের অপেক্ষায় আছে।',
    en: 'This is a late entry and is waiting for manager approval.',
  },
  MORTALITY_HIGH: {
    bn: 'আজকের মৃত্যুর হার স্বাভাবিকের চেয়ে বেশি।',
    en: "Today's mortality is higher than normal.",
  },
  FEED_DEVIATION: {
    bn: 'আজকের খাদ্য লক্ষ্যমাত্রা থেকে অনেক আলাদা।',
    en: "Today's feed is far from the target.",
  },
  WITHDRAWAL_NOT_VERIFIED: ERROR_CATALOGUE.WITHDRAWAL_NOT_VERIFIED,
  NEGATIVE_STOCK_OVERRIDE: {
    bn: 'মজুদের চেয়ে বেশি খরচ দেখানো হয়েছে (কারণসহ)।',
    en: 'More was used than is in stock (override with a reason).',
  },
  NOTIFIABLE_SUSPECTED: {
    bn: 'এই লক্ষণ সরকারি দপ্তরে জানানোর মতো রোগের হতে পারে। এটি রোগ নির্ণয় নয়। উপজেলা দপ্তরে যোগাযোগ করুন।',
    en: 'These signs may point to a disease that must be reported. This is not a diagnosis. Contact the upazila office.',
  },
  CONFLICT_FLAGGED: {
    bn: 'অন্য ডিভাইসের তথ্যের সাথে মিলিয়ে দেখা দরকার।',
    en: 'This needs checking against an entry from another device.',
  },
} as const satisfies Record<string, { bn: string; en: string }>);

export type WarningCode = keyof typeof WARNING_CATALOGUE;

export type Language = 'bn' | 'en';

export function isErrorCode(value: unknown): value is ErrorCode {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(ERROR_CATALOGUE, value);
}

export function httpStatusFor(code: ErrorCode): number {
  return ERROR_CATALOGUE[code].httpStatus;
}

/** The message for `code` in `lang` (Bangla by default, APIEndpoint §1.1). */
export function errorMessage(code: ErrorCode, lang: Language = 'bn'): string {
  return ERROR_CATALOGUE[code][lang];
}

export function warningMessage(code: WarningCode, lang: Language = 'bn'): string {
  return WARNING_CATALOGUE[code][lang];
}
