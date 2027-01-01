import { type SymptomSeverity } from '@prisma/client';

import { type Formatter, type Text } from '../../../common/i18n/format';
import { documentNumber, type PrintDocument, type PrintFact } from '../../../integrations/pdf';
import { type BatchKpis, type BatchRow } from '../../batches';
import { type HealthEventDetailResponse, type NotifiableResponse } from '../dto/health-event.dto';
import { type IncidentPlace } from '../repositories/health-events.repository';

const SEVERITIES: Readonly<Record<SymptomSeverity, Text>> = {
  MILD: { bn: 'হালকা', en: 'Mild' },
  MODERATE: { bn: 'মাঝারি', en: 'Moderate' },
  SEVERE: { bn: 'গুরুতর', en: 'Severe' },
};
const NOT_KNOWN: Text = { bn: 'জানা নেই', en: 'Not known' };

/** For the livestock or fisheries office: what was seen and where. Never a diagnosis (FR-HLT-17). */
export function incidentOf(
  f: Formatter,
  from: PrintDocument['from'],
  event: HealthEventDetailResponse,
  office: NotifiableResponse['office'],
  batch: BatchRow,
  place: IncidentPlace,
  symptoms: readonly Text[],
  figures: Pick<BatchKpis, 'population' | 'cumMortality' | 'asOf'>,
): PrintDocument {
  const fact = (label: Text, value: string | null): PrintFact[] =>
    value ? [{ label: f.text(label), value }] : [];
  const animals = (n: number): string => f.number(n);
  return {
    title: f.text({ bn: 'রোগের সন্দেহ: প্রাথমিক বিবরণ', en: 'Suspected disease: incident summary' }),
    number: documentNumber(event.id),
    date: f.date(event.eventDate),
    from,
    facts: [
      ...fact(
        { bn: 'যে অফিসে জানাবেন', en: 'Office to contact' },
        [
          `${office.upazila}, ${office.district}: ${f.text(
            office.kind === 'FISHERIES'
              ? { bn: 'উপজেলা মৎস্য অফিস', en: 'Upazila Fisheries Office' }
              : { bn: 'উপজেলা প্রাণিসম্পদ অফিস', en: 'Upazila Livestock Office' },
          )}`,
          office.address,
          office.phone && f.text({ bn: `ফোন: ${office.phone}`, en: `Phone: ${office.phone}` }),
        ]
          .filter(Boolean)
          .join('\n'),
      ),
      ...fact({ bn: 'ব্যাচ', en: 'Batch' }, batch.code),
      ...fact({ bn: 'প্রজাতি', en: 'Species' }, f.text(place.species)),
      ...fact({ bn: 'শেড বা পুকুর', en: 'Shed or pond' }, place.unit),
      ...fact({ bn: 'শুরুর তারিখ', en: 'Placed on' }, f.date(batch.data.startDate)),
      ...fact({ bn: 'শুরুর সংখ্যা', en: 'Placed' }, animals(batch.data.initialQty)),
      ...fact(
        { bn: `জীবিত (${f.date(figures.asOf)})`, en: `Alive (${f.date(figures.asOf)})` },
        animals(figures.population),
      ),
      ...fact({ bn: 'এ পর্যন্ত মৃত্যু', en: 'Died so far' }, animals(figures.cumMortality)),
      ...fact({ bn: 'লক্ষণ', en: 'Symptoms' }, symptoms.map((s) => f.text(s)).join(', ') || f.text(NOT_KNOWN)),
      ...fact(
        { bn: 'তীব্রতা', en: 'Severity' },
        f.text(event.severity ? SEVERITIES[event.severity] : NOT_KNOWN),
      ),
      ...fact({ bn: 'মন্তব্য', en: 'Notes' }, event.notes),
      ...fact({ bn: 'যিনি দেখেছেন', en: 'Seen by' }, event.administeredByName),
      ...(event.photos.length
        ? fact({ bn: 'ছবি ও ভিডিও', en: 'Photos and videos' }, f.number(event.photos.length))
        : []),
    ],
    notes: [
      f.text({
        bn: 'এটি খামারির সন্দেহ, রোগ নির্ণয় নয়। রোগ নিশ্চিত করবেন ভেটেরিনারি বা মৎস্য কর্মকর্তা।',
        en: 'This is a suspicion of the farmer, not a diagnosis. A veterinary or fisheries officer confirms it.',
      }),
    ],
    signatures: [f.text({ bn: 'খামারির সই', en: 'Farmer' }), f.text({ bn: 'কর্মকর্তার সই', en: 'Officer' })],
  };
}
