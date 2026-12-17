import { finiteNumber } from './untyped';

/**
 * The currency of a fuel cost (W-2). Amounts are never converted, and amounts
 * of different currencies are never added together.
 */

/** Offered beside a cost: USD and EUR, then the currencies in use in Africa, by ISO 4217 code. */
export const CURRENCIES: readonly { code: string; name: string }[] = [
  { code: 'USD', name: 'US dollar' },
  { code: 'EUR', name: 'Euro' },
  { code: 'AOA', name: 'Angolan kwanza' },
  { code: 'BIF', name: 'Burundian franc' },
  { code: 'BWP', name: 'Botswana pula' },
  { code: 'CDF', name: 'Congolese franc' },
  { code: 'CVE', name: 'Cape Verdean escudo' },
  { code: 'DJF', name: 'Djiboutian franc' },
  { code: 'DZD', name: 'Algerian dinar' },
  { code: 'EGP', name: 'Egyptian pound' },
  { code: 'ERN', name: 'Eritrean nakfa' },
  { code: 'ETB', name: 'Ethiopian birr' },
  { code: 'GHS', name: 'Ghanaian cedi' },
  { code: 'GMD', name: 'Gambian dalasi' },
  { code: 'GNF', name: 'Guinean franc' },
  { code: 'KES', name: 'Kenyan shilling' },
  { code: 'KMF', name: 'Comorian franc' },
  { code: 'LRD', name: 'Liberian dollar' },
  { code: 'LSL', name: 'Lesotho loti' },
  { code: 'LYD', name: 'Libyan dinar' },
  { code: 'MAD', name: 'Moroccan dirham' },
  { code: 'MGA', name: 'Malagasy ariary' },
  { code: 'MRU', name: 'Mauritanian ouguiya' },
  { code: 'MUR', name: 'Mauritian rupee' },
  { code: 'MWK', name: 'Malawian kwacha' },
  { code: 'MZN', name: 'Mozambican metical' },
  { code: 'NAD', name: 'Namibian dollar' },
  { code: 'NGN', name: 'Nigerian naira' },
  { code: 'RWF', name: 'Rwandan franc' },
  { code: 'SCR', name: 'Seychellois rupee' },
  { code: 'SDG', name: 'Sudanese pound' },
  { code: 'SLE', name: 'Sierra Leonean leone' },
  { code: 'SOS', name: 'Somali shilling' },
  { code: 'SSP', name: 'South Sudanese pound' },
  { code: 'STN', name: 'São Tomé and Príncipe dobra' },
  { code: 'SZL', name: 'Eswatini lilangeni' },
  { code: 'TND', name: 'Tunisian dinar' },
  { code: 'TZS', name: 'Tanzanian shilling' },
  { code: 'UGX', name: 'Ugandan shilling' },
  { code: 'XAF', name: 'Central African CFA franc' },
  { code: 'XOF', name: 'West African CFA franc' },
  { code: 'ZAR', name: 'South African rand' },
  { code: 'ZMW', name: 'Zambian kwacha' },
  { code: 'ZWG', name: 'Zimbabwe Gold' },
];

/** Null when the cost may be saved, otherwise the message to show. No cost needs no currency. */
export function fuelCostError(cost: number | undefined, currency: string): string | null {
  return cost !== undefined && !currency ? 'Choose the currency of the total cost.' : null;
}

/**
 * The fuel cost saved with an event, for the lists and the export alike. The
 * details come from the server as they were sent: a cost counts only as a
 * finite number, a currency only as one of the codes above.
 */
export function savedFuelCost(
  details: { fuelCost?: unknown; fuelCurrency?: unknown } | null | undefined
): { cost: number; currency: string | null } | null {
  const cost = finiteNumber(details?.fuelCost);
  if (cost === undefined) return null;
  return { cost, currency: CURRENCIES.find((c) => c.code === details?.fuelCurrency)?.code ?? null };
}

/** "32,000 KES"; null when no cost was saved. A missing currency is said, never guessed. */
export function fuelCostText(
  details: { fuelCost?: unknown; fuelCurrency?: unknown } | null | undefined
): string | null {
  const saved = savedFuelCost(details);
  if (!saved) return null;
  const amount = saved.cost.toLocaleString('en-US', { maximumFractionDigits: 20 });
  return `${amount} ${saved.currency ?? '(currency not recorded)'}`;
}
