// W-2 (docs/saas/IMPLEMENTATION_STATUS.md): the currency of a fuel cost.
import assert from 'node:assert/strict';
import test from 'node:test';
import { CURRENCIES, fuelCostError, fuelCostText } from './currency';

test('the list is USD, EUR, then every currency in use in an African country, by ISO 4217 code', () => {
  assert.deepEqual(CURRENCIES.map((c) => c.code), ['USD', 'EUR', ...(
    'AOA BIF BWP CDF CVE DJF DZD EGP ERN ETB GHS GMD GNF KES KMF LRD LSL LYD MAD MGA MRU MUR MWK MZN '
    + 'NAD NGN RWF SCR SDG SLE SOS SSP STN SZL TND TZS UGX XAF XOF ZAR ZMW ZWG').split(' ')]);
  assert.ok(CURRENCIES.every((c) => c.name.trim()), 'every currency has a name');
});

test('a cost without a currency is refused; no cost, or a cost with its currency, is not', () => {
  assert.match(fuelCostError(32000, '') ?? '', /currency/i);
  assert.match(fuelCostError(0, '') ?? '', /currency/i);
  assert.equal(fuelCostError(32000, 'KES'), null);
  assert.equal(fuelCostError(undefined, 'KES'), null);
});

test('a cost is shown with its currency, and one saved without a currency says so', () => {
  assert.equal(fuelCostText({ fuelCost: 32000, fuelCurrency: 'KES' }), '32,000 KES');
  assert.equal(fuelCostText({ fuelCost: 32000 }), '32,000 (currency not recorded)');
  assert.equal(fuelCostText({ fuelCost: 0, fuelCurrency: 'USD' }), '0 USD');
  assert.equal(fuelCostText({}), null);
  assert.equal(fuelCostText(undefined), null);
});

test('RF-293: a hand-made cost or currency is never shown and never throws', () => {
  const object = { t: 'n', f: 'HYPERLINK("http://x.invalid","1")' };
  for (const fuelCost of [object, [5], '32000', '', true, null, NaN, Infinity, -Infinity]) {
    assert.equal(fuelCostText({ fuelCost, fuelCurrency: 'KES' }), null, `cost ${String(fuelCost)}`);
  }
  for (const fuelCurrency of ['XXX', 'kes', ' KES', '', 'constructor', object, ['KES'], 1, null]) {
    assert.equal(fuelCostText({ fuelCost: 5, fuelCurrency }), '5 (currency not recorded)', `currency ${String(fuelCurrency)}`);
  }
  assert.equal(fuelCostText(null), null);
});
