import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CHARGING_EFFICIENCY,
  WEATHER_MULTIPLIERS,
  calculateAnnualComparison,
  calculateChargeSession,
  calculateDcChargeMinutes,
  calculateGridEnergyKwh,
  formatCentsPerKwh,
  formatCurrency,
  formatDuration,
  formatGasPrice,
  recommendHomeCharger,
  roundUsd,
  validateSocRange,
} from './evMath.ts';

test('Grid-to-battery charging efficiencies match engineering spec (L1=0.80, L2=0.90, DC=0.93)', () => {
  assert.equal(CHARGING_EFFICIENCY.l1, 0.80);
  assert.equal(CHARGING_EFFICIENCY.l2, 0.90);
  assert.equal(CHARGING_EFFICIENCY.dc, 0.93);

  // 75 kWh pack, 20% -> 80% (45 kWh added to battery)
  const l1 = calculateGridEnergyKwh(75, 20, 80, 'l1');
  assert.ok(Math.abs(l1.batteryKwh - 45) < 1e-9);
  assert.ok(Math.abs(l1.gridKwh - 56.25) < 1e-9); // 45 / 0.80 = 56.25 kWh

  const l2 = calculateGridEnergyKwh(75, 20, 80, 'l2');
  assert.ok(Math.abs(l2.gridKwh - 50) < 1e-9); // 45 / 0.90 = 50.00 kWh
  assert.ok(Math.abs(l2.lossKwh - 5) < 1e-9);

  const dc = calculateGridEnergyKwh(75, 20, 80, 'dc');
  assert.ok(Math.abs(dc.gridKwh - 45 / 0.93) < 1e-9);
});

test('AC charging time caps EVSE power at vehicleMaxAcKw and includes charging efficiency', () => {
  // Nissan Ariya maxAcKw = 7.2 kW plugged into 48A (11.52 kW) EVSE -> capped at 7.2 kW
  const res = calculateChargeSession({
    usableBatteryKwh: 87,
    startSocPct: 20,
    endSocPct: 80,
    level: 'l2',
    evsePowerKw: 11.52,
    vehicleMaxAcKw: 7.2,
    rateDollarsPerKwh: 0.16,
    epaRangeMi: 272,
  });

  assert.equal(res.isAcCappedByVehicle, true);
  assert.equal(res.effectivePowerKw, 7.2);
  // t_AC = (87 * 0.60) / (7.2 * 0.90) = 52.2 / 6.48 = 8.0555... hours
  assert.ok(Math.abs(res.chargeHours - 52.2 / (7.2 * 0.9)) < 1e-9);
  // Grid energy = 52.2 / 0.90 = 58.0 kWh -> cost @ $0.16 = $9.28
  assert.ok(Math.abs(res.totalCostDollars - 9.28) < 1e-9);
});

test('DC Fast charging matches OEM 10-80% time and applies realistic CV taper above 80%', () => {
  // Tesla Model Y: 75 kWh usable, 27 min 10-80%
  const fast10to80 = calculateDcChargeMinutes(75, 10, 80, 27, 250, 250);
  assert.ok(Math.abs(fast10to80.totalMinutes - 27) < 0.05);
  assert.equal(fast10to80.taperApplied, false);

  // 10-100% must take significantly longer due to 80-100% CV taper
  const fast10to100 = calculateDcChargeMinutes(75, 10, 100, 27, 250, 250);
  assert.equal(fast10to100.taperApplied, true);
  const extraTop20Min = fast10to100.totalMinutes - fast10to80.totalMinutes;
  // Last 20% (15 kWh) should take more minutes than 20% in the middle (7.7 min)
  assert.ok(extraTop20Min > 22 && extraTop20Min < 55, `Expected realistic 80-100% taper, got ${extraTop20Min} min`);
});

test('Annual EPA combE avoids double-counting Level 2 loss (SAE J1634) and applies cold multipliers', () => {
  assert.equal(WEATHER_MULTIPLIERS.normal.multiplier, 1.0);
  assert.equal(WEATHER_MULTIPLIERS.cold.multiplier, 1.22);
  assert.equal(WEATHER_MULTIPLIERS.severe.multiplier, 1.38);

  const mild = calculateAnnualComparison({
    epaCombKwhPer100Mi: 29,
    annualMiles: 13500,
    homeRateDollarsPerKwh: 0.3278,
    touRateDollarsPerKwh: 0.245,
    gasPricePerGallon: 4.59,
    rivalMpg: 30,
    weatherMode: 'normal',
  });

  const severe = calculateAnnualComparison({
    epaCombKwhPer100Mi: 29,
    annualMiles: 13500,
    homeRateDollarsPerKwh: 0.3278,
    touRateDollarsPerKwh: 0.245,
    gasPricePerGallon: 4.59,
    rivalMpg: 30,
    weatherMode: 'severe',
  });

  // Annual EV cost (L2, EPA wall-to-wheels): (13500 / 100) * 29 * 0.3278 = 3915 * 0.3278 = $1,283.337
  assert.ok(Math.abs(mild.annualGridKwhL2 - 3915) < 1e-6);
  assert.ok(Math.abs(mild.annualHomeL2Cost - 1283.337) < 0.01);
  // Level 1 applies relative penalty (0.90 / 0.80 = 1.125x)
  assert.ok(Math.abs(mild.annualGridKwhL1 - 3915 * (0.9 / 0.8)) < 1e-6);
  // DC Fast applies relative advantage (0.90 / 0.93)
  assert.ok(Math.abs(mild.annualGridKwhDc - 3915 * (0.9 / 0.93)) < 1e-6);
  // Annual Gas cost = (13500 / 30) * 4.59 = $2,065.50
  assert.ok(Math.abs(mild.annualGasCost - 2065.5) < 0.01);
  assert.ok(Math.abs(mild.annualSavingsHomeVsGas - (2065.5 - 1283.337)) < 0.02);
  assert.ok(Math.abs(mild.fiveYearSavingsHomeVsGas - (2065.5 - 1283.337) * 5) < 0.05);

  // Severe cold increases EV energy cost by exact 1.38x
  assert.ok(Math.abs(severe.annualHomeL2Cost - mild.annualHomeL2Cost * 1.38) < 0.02);
});

test('Home charger recommendation matches NEC 125% breaker sizing rules', () => {
  const rec48 = recommendHomeCharger({ shortName: 'Tesla Model Y', maxAcKw: 11.5, usableBatteryKwh: 75 });
  assert.equal(rec48.recommendedAmps, 48);
  assert.equal(rec48.requiredBreakerAmps, 60);

  const rec32 = recommendHomeCharger({ shortName: 'Nissan Leaf', maxAcKw: 6.6, usableBatteryKwh: 59 });
  assert.equal(rec32.recommendedAmps, 32);
  assert.equal(rec32.requiredBreakerAmps, 40);

  const rec80 = recommendHomeCharger({ shortName: 'Chevrolet Silverado EV', maxAcKw: 19.2, usableBatteryKwh: 205 });
  assert.equal(rec80.recommendedAmps, 80);
  assert.equal(rec80.requiredBreakerAmps, 100);
});

test('Formatting helpers render clean duration, USD currency, and energy units', () => {
  assert.equal(formatDuration(0.45), '27 min');
  assert.equal(formatDuration(2.5), '2 hr 30 min');
  assert.equal(formatDuration(4.0), '4 hr');
  assert.equal(roundUsd(12.345), 12.35);
  assert.equal(formatCurrency(1234.5), '$1,234.50');
  assert.equal(formatCurrency(-42.1), '-$42.10');
  assert.equal(formatCentsPerKwh(32.78), '32.78¢/kWh');
  assert.equal(formatGasPrice(4.59), '$4.59/gal');
});

test('SoC clamping (0-100) and strict start >= end rejection', () => {
  assert.deepEqual(validateSocRange(-10, 120), { start: 0, end: 100 });
  assert.throws(() => validateSocRange(80, 80), RangeError);
  assert.throws(() => validateSocRange(90, 20), RangeError);
  assert.throws(() => calculateGridEnergyKwh(75, 50, 50, 'l2'), RangeError);
  assert.throws(() => calculateDcChargeMinutes(75, 85, 80, 27), RangeError);
});

test('DC Fast exposes two-segment time breakdown (timeTo80Minutes + timeAbove80Minutes) and taper C-rate', () => {
  const dc = calculateChargeSession({
    usableBatteryKwh: 75,
    startSocPct: 10,
    endSocPct: 100,
    level: 'dc',
    evsePowerKw: 250,
    vehicleMaxAcKw: 11.5,
    vehicleMaxDcKw: 250,
    dc10To80Min: 27,
    rateDollarsPerKwh: 0.44,
  });
  assert.ok(dc.timeTo80Minutes !== undefined && Math.abs(dc.timeTo80Minutes - 27) < 0.05);
  assert.ok(dc.timeAbove80Minutes !== undefined && dc.timeAbove80Minutes > 22);
  assert.ok(Math.abs((dc.timeTo80Minutes! + dc.timeAbove80Minutes!) - dc.chargeMinutes) < 1e-6);
  assert.ok(dc.dcTaperSummary !== undefined);
  assert.equal(dc.dcTaperSummary!.fraction80To90, 0.38);
  assert.equal(dc.dcTaperSummary!.fraction90To100, 0.17);
  // Above-80% average C-rate for 75 kWh Model Y (27m 10-80%) sits near ~0.37C
  assert.ok(dc.dcTaperSummary!.above80AvgCRate > 0.3 && dc.dcTaperSummary!.above80AvgCRate < 0.45);
});

test('AC-limit boundary test: 32A EVSE (7.68 kW) with 48A OBC (11.52 kW) pins exact battery-side kW', () => {
  // Grid-side AC input convention (SAE J1772):
  // P_effective_AC = min(7.68 kW, 11.52 kW) = 7.68 kW (EVSE-limited, not OBC-capped)
  // Expected battery-side DC power = 7.68 kW * 0.90 = 6.912 kW
  const evseLimited = calculateChargeSession({
    usableBatteryKwh: 75,
    startSocPct: 20,
    endSocPct: 80,
    level: 'l2',
    evsePowerKw: 7.68,     // 32A @ 240V AC
    vehicleMaxAcKw: 11.52, // 48A @ 240V AC OBC
    rateDollarsPerKwh: 0.18,
  });

  assert.equal(evseLimited.isAcCappedByVehicle, false);
  // Locks min() direction: 32A EVSE (7.68 kW) MUST govern over 48A OBC (11.52 kW) -> 6.912 kW, not 10.368 kW
  assert.equal(evseLimited.effectivePowerKw, Math.min(7.68, 11.52));
  assert.ok(Math.abs(evseLimited.batteryPowerKw - 6.912) < 1e-9 && evseLimited.batteryPowerKw < 11.52 * 0.9);
  // 45 kWh added / 6.912 kW = 6.510416666... hours
  assert.ok(Math.abs(evseLimited.chargeHours - 45 / 6.912) < 1e-9);

  // Symmetric opposite boundary: 48A EVSE (11.52 kW) into 32A OBC (7.68 kW) -> identical 6.912 kW battery-side
  const obcLimited = calculateChargeSession({
    usableBatteryKwh: 75,
    startSocPct: 20,
    endSocPct: 80,
    level: 'l2',
    evsePowerKw: 11.52,
    vehicleMaxAcKw: 7.68,
    rateDollarsPerKwh: 0.18,
  });

  assert.equal(obcLimited.isAcCappedByVehicle, true);
  assert.ok(Math.abs(obcLimited.batteryPowerKw - 6.912) < 1e-9);
  assert.ok(Math.abs(obcLimited.chargeHours - evseLimited.chargeHours) < 1e-9);
});
