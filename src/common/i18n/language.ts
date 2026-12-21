import { type Language } from '@khamarpro/shared';

/**
 * Picks the error-message language from Accept-Language (APIEndpoint §1.1): English only when the
 * client asks for it first; Bangla otherwise (the default).
 */
export function resolveLanguage(acceptLanguage: string | string[] | undefined): Language {
  const header = Array.isArray(acceptLanguage) ? acceptLanguage[0] : acceptLanguage;
  if (!header) return 'bn';
  const ranked = header
    .split(',')
    .map((part, index) => {
      const [tag = '', ...params] = part.trim().toLowerCase().split(';');
      const q = params.map((p) => p.trim()).find((p) => p.startsWith('q='));
      const weight = q ? Number(q.slice(2)) : 1;
      return { lang: tag.split('-')[0] ?? '', weight: Number.isFinite(weight) ? weight : 0, index };
    })
    // q=0 (or an unreadable q) means "not acceptable".
    .filter((x) => (x.lang === 'bn' || x.lang === 'en') && x.weight > 0)
    .sort((a, b) => b.weight - a.weight || a.index - b.index);
  return ranked[0]?.lang === 'en' ? 'en' : 'bn';
}
