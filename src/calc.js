// P7: savings calculator. Pure functions — run in the browser and in node tests.
// Monthly saving = energy saved × energy rate + peak-demand kW cut × (capacity + network).
// Excludes AFA, retail charge and taxes.

const round2 = n => Math.round((n + Number.EPSILON) * 100) / 100;

/** inputs: {kwh} for General tariffs; {peakKwh, offPeakKwh} for ToU; {kw} for both. */
export function validateInputs(tariff, inputs) {
  const fields = tariff.tou ? ['peakKwh', 'offPeakKwh', 'kw'] : ['kwh', 'kw'];
  for (const f of fields) {
    const raw = inputs[f];
    if (raw === undefined || raw === null || String(raw).trim() === '') return { ok: false, error: 'Fill in every box. Use 0 if there is no saving.' };
    const n = Number(raw);
    if (!Number.isFinite(n) || n < 0) return { ok: false, error: 'Enter a number of 0 or more.' };
  }
  const values = Object.fromEntries(fields.map(f => [f, Number(inputs[f])]));
  if (fields.every(f => values[f] === 0)) return { ok: false, error: 'Enter at least one saving.' };
  return { ok: true, values };
}

export function monthlySaving(tariff, v) {
  const energy = tariff.tou
    ? (v.peakKwh * tariff.peakSen + v.offPeakKwh * tariff.offPeakSen) / 100
    : (v.kwh * tariff.energySen) / 100;
  const demand = v.kw * (tariff.capacityRm + tariff.networkRm);
  return { energy: round2(energy), demand: round2(demand), month: round2(energy + demand), year: round2((energy + demand) * 12) };
}

export function calculate(tariff, inputs) {
  const check = validateInputs(tariff, inputs);
  if (!check.ok) return check;
  return { ok: true, ...monthlySaving(tariff, check.values) };
}

export const formatRM = n => 'RM' + n.toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
