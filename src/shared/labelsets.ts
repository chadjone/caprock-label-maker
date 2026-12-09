import type { LabelRequest } from './types';

/**
 * Which labels go on each kind of equipment.
 *
 * The last two digits of a unit number say what the unit is. When the Hub asks
 * to print "the labels for unit 100120", the list below decides what comes out.
 *
 * TO ADD A LABEL TO A KIND OF EQUIPMENT: add a line to its `labels` list with
 * the template id (see templates.ts) and how many copies, then release an
 * update. Example:
 *     { template: 'warning-electrical', copies: 2 },
 *
 * Right now every kind only gets its unit number label, because the full
 * sets have not been decided yet.
 */
export interface EquipmentType {
  suffix: string;
  name: string;
  labels: { template: string; copies: number }[];
}

export const EQUIPMENT_TYPES: EquipmentType[] = [
  { suffix: '20', name: 'Surveillance trailer', labels: [{ template: 'unit-4x12', copies: 1 }] },
  { suffix: '55', name: 'ESS trailer', labels: [{ template: 'unit-4x12', copies: 1 }] },
  { suffix: '50', name: 'ESS skid', labels: [{ template: 'unit-4x12', copies: 1 }] },
  { suffix: '35', name: 'Portable mast', labels: [{ template: 'unit-4x12', copies: 1 }] },
  { suffix: '80', name: 'Light tower', labels: [{ template: 'unit-4x12', copies: 1 }] },
  { suffix: '10', name: 'Pole camera', labels: [{ template: 'unit-2x6', copies: 1 }] },
  { suffix: '40', name: 'Solar battery', labels: [{ template: 'unit-2x6', copies: 1 }] },
];

/** Used when the unit number does not end in a known pair of digits. */
export const FALLBACK_SET: EquipmentType['labels'] = [{ template: 'unit-4x12', copies: 1 }];

export function equipmentFor(unit: string): EquipmentType | null {
  const digits = unit.replace(/\D/g, '');
  return EQUIPMENT_TYPES.find((t) => digits.endsWith(t.suffix)) ?? null;
}

/** The labels to print for a unit, each repeated `sets` times. */
export function labelSetFor(unit: string, sets = 1): LabelRequest[] {
  const list = equipmentFor(unit)?.labels ?? FALLBACK_SET;
  return list.map((l) => ({ template: l.template, values: { unit }, copies: l.copies * sets }));
}
