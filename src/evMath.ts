/**
 * Single Source of Truth EV Charging Cost, Time & Gas Savings Engineering Engine.
 *
 * Physics, Standards & Conventions:
 * - Grid-to-Battery Charging Efficiency (eta):
 *     Level 1 (120V / 12A continuous = 1.44 kW): eta = 0.80 (20% grid-to-battery loss)
 *     Level 2 (240V / 16A-80A = 3.84-19.2 kW):   eta = 0.90 (10% grid-to-battery loss)
 *     DC Fast Charging (50-350 kW):              eta = 0.93 (7% energy transfer loss) + 80-100% CV taper
 * - AC Power Limit Convention (Grid-Side AC Input):
 *     Both P_EVSE and P_vehicle_max_AC follow SAE J1772 grid-side AC input power
 *     (e.g., 48A * 240V = 11.52 kW). Battery-side power is min(P_EVSE, P_vehicle_max_AC) * eta.
 *     (If an OEM spec sheet reports DC battery-side onboard output instead of AC input,
 *     divide that spec by eta_L2 before passing as vehicleMaxAcKw.)
 * - Annual EPA combE (SAE J1634 / 40 CFR 600.116-12):
 *     Official U.S. EPA kWh/100 mi is measured wall-to-wheels at a 240V L2 outlet and
 *     ALREADY embeds L2 charging losses. Annual L2 cost uses combE directly (no double-counting).
 * - Cold Weather Consumption Multipliers (Empirical Sources):
 *     normal (68°F /  20°C): 1.00x baseline
 *     cold   (32°F /   0°C): 1.22x (~18% range loss; Recurrent Auto 10,000+ EV fleet winter study & AAA)
 *     severe (14°F / -10°C): 1.38x (~28% range loss; AAA 20°F HVAC study & NAF/Motor.no El Prix winter tests)
 * - Monetary Rounding:
 *     All intermediate energy, duration, and dollar calculations retain full IEEE-754 precision;
 *     monetary rounding (roundUsd / formatCurrency) is applied strictly once at final presentation.
 */

export type WeatherMode = 'normal' | 'cold' | 'severe';
export type ChargerLevel = 'l1' | 'l2' | 'dc';

export interface VehicleSpec {
  slug: string;
  rank: number;
  top12: boolean;
  year: number;
  make: string;
  model: string;
  fullName: string;
  shortName: string;
  bodyClass: string;
  epaVehicleClass: string;
  drivetrain: string;
  epaId: string | null;
  usableBatteryKwh: number;
  grossBatteryKwh: number;
  epaCombKwhPer100Mi: number;
  epaMpge: number;
  epaRangeMi: number;
  epaRangeCityMi: number;
  epaRangeHwyMi: number;
  epaCharge240Hours: number;
  maxAcKw: number;
  maxDcKw: number;
  dc10To80Min: number;
  connectorType: string;
  voltageArch: string;
  gasRival: {
    name: string;
    mpg: number;
  };
}

export interface StateRate {
  code: string;
  slug: string;
  name: string;
  padd: string;
  top10: boolean;
  electricityCents: number;
  electricityDollarsPerKwh: number;
  gasPricePerGallon: number;
  touOffPeakCents: number;
  touOffPeakDollarsPerKwh: number;
  touNote: string;
  costRank: number;
  vsUsAvgCents: number;
  vsUsAvgPct: number;
}

export const CHARGING_EFFICIENCY: Record<ChargerLevel, number> = {
  l1: 0.80,
  l2: 0.90,
  dc: 0.93,
};

export const WEATHER_MULTIPLIERS: Record<
  WeatherMode,
  { multiplier: number; label: string; tempLabel: string; rangeLossPct: number }
> = {
  normal: { multiplier: 1.0, label: 'Mild', tempLabel: '68°F / 20°C', rangeLossPct: 0 },
  cold: { multiplier: 1.22, label: 'Freezing', tempLabel: '32°F / 0°C', rangeLossPct: 18 },
  severe: { multiplier: 1.38, label: 'Severe Winter', tempLabel: '14°F / -10°C', rangeLossPct: 28 },
};

export const DEFAULT_DC_FAST_RATE_DOLLARS = 0.44;
export const DEFAULT_ANNUAL_MILES = 13500; // US FHWA average annual miles per driver

export interface EvsePreset {
  id: string;
  label: string;
  shortLabel: string;
  level: ChargerLevel;
  voltage: number;
  amps: number;
  powerKw: number;
  breakerAmps: number | null;
  outletOrWiring: string;
}

export const EVSE_PRESETS: EvsePreset[] = [
  {
    id: 'l1-12a',
    label: 'Level 1 — Standard Wall Outlet (120V / 12A · 1.44 kW)',
    shortLabel: 'Level 1 (1.4 kW)',
    level: 'l1',
    voltage: 120,
    amps: 12,
    powerKw: 1.44,
    breakerAmps: 15,
    outletOrWiring: 'Standard NEMA 5-15 household outlet',
  },
  {
    id: 'l2-32a',
    label: 'Level 2 — 32A Home Charger (240V · 7.7 kW)',
    shortLabel: 'Level 2 · 32A (7.7 kW)',
    level: 'l2',
    voltage: 240,
    amps: 32,
    powerKw: 7.68,
    breakerAmps: 40,
    outletOrWiring: '40A circuit breaker (NEMA 14-50 or hardwired)',
  },
  {
    id: 'l2-40a',
    label: 'Level 2 — 40A Home Charger (240V · 9.6 kW)',
    shortLabel: 'Level 2 · 40A (9.6 kW)',
    level: 'l2',
    voltage: 240,
    amps: 40,
    powerKw: 9.6,
    breakerAmps: 50,
    outletOrWiring: '50A circuit breaker (NEMA 14-50 plug-in or hardwired)',
  },
  {
    id: 'l2-48a',
    label: 'Level 2 — 48A Hardwired Charger (240V · 11.5 kW)',
    shortLabel: 'Level 2 · 48A (11.5 kW)',
    level: 'l2',
    voltage: 240,
    amps: 48,
    powerKw: 11.52,
    breakerAmps: 60,
    outletOrWiring: '60A hardwired circuit breaker (NEC 125% rule)',
  },
  {
    id: 'l2-80a',
    label: 'Level 2 — 80A High-Power Charger (240V · 19.2 kW)',
    shortLabel: 'Level 2 · 80A (19.2 kW)',
    level: 'l2',
    voltage: 240,
    amps: 80,
    powerKw: 19.2,
    breakerAmps: 100,
    outletOrWiring: '100A dedicated hardwired circuit',
  },
  {
    id: 'dc-fast',
    label: 'DC Fast Charger — Public Supercharger / CCS (150–350 kW)',
    shortLabel: 'DC Fast (Public)',
    level: 'dc',
    voltage: 400,
    amps: 500,
    powerKw: 250,
    breakerAmps: null,
    outletOrWiring: 'Public DC fast charging station',
  },
];

export interface ChargeSessionInput {
  usableBatteryKwh: number;
  startSocPct: number;
  endSocPct: number;
  level: ChargerLevel;
  evsePowerKw: number;
  vehicleMaxAcKw: number;
  vehicleMaxDcKw?: number;
  dc10To80Min?: number;
  rateDollarsPerKwh: number;
  epaRangeMi?: number;
  weatherMode?: WeatherMode;
}

export const DC_TAPER_FRACTIONS = {
  from80To90: 0.38,
  from90To100: 0.17,
  cap80To90Kw: 55,
  cap90To100Kw: 25,
} as const;

export interface ChargeSessionResult {
  deltaSocFraction: number;
  efficiency: number;
  batteryKwhAdded: number;
  gridKwhDrawn: number;
  energyLostKwh: number;
  /** Grid-side AC input kW for L1/L2, or average battery-side DC kW for DC Fast. */
  effectivePowerKw: number;
  /** Net battery-side charging power (kW): effectivePowerKw * eta for AC; avg DC battery kW for DC Fast. */
  batteryPowerKw: number;
  isAcCappedByVehicle: boolean;
  chargeHours: number;
  chargeMinutes: number;
  totalCostDollars: number;
  milesAdded: number;
  costPer100MiDollars: number;
  taperApplied: boolean;
  timeTo80Minutes?: number;
  timeAbove80Minutes?: number;
  dcTaperSummary?: {
    fraction80To90: number;
    fraction90To100: number;
    plateauCRate: number;
    above80AvgCRate: number;
  };
  dcSegmentMinutes?: {
    below10: number;
    from10To80: number;
    from80To90: number;
    from90To100: number;
  };
}

export interface AnnualComparisonInput {
  epaCombKwhPer100Mi: number;
  annualMiles: number;
  homeRateDollarsPerKwh: number;
  touRateDollarsPerKwh: number;
  dcRateDollarsPerKwh?: number;
  gasPricePerGallon: number;
  rivalMpg: number;
  weatherMode?: WeatherMode;
}

export interface AnnualComparisonResult {
  weatherMultiplier: number;
  effectiveKwhPer100Mi: number;
  annualGridKwhL1: number;
  annualGridKwhL2: number;
  annualGridKwhDc: number;
  annualHomeL1Cost: number;
  annualHomeL2Cost: number;
  annualTouL2Cost: number;
  annualDcFastCost: number;
  annualGasCost: number;
  annualSavingsHomeVsGas: number;
  annualSavingsTouVsGas: number;
  annualSavingsDcVsGas: number;
  fiveYearHomeL2Cost: number;
  fiveYearTouL2Cost: number;
  fiveYearDcFastCost: number;
  fiveYearGasCost: number;
  fiveYearSavingsHomeVsGas: number;
  fiveYearSavingsTouVsGas: number;
  homeCostPer100Mi: number;
  touCostPer100Mi: number;
  dcCostPer100Mi: number;
  gasCostPer100Mi: number;
}

export interface HomeChargerRecommendation {
  recommendedAmps: number;
  recommendedKw: number;
  requiredBreakerAmps: number;
  wiringType: string;
  headline: string;
  explanation: string;
}

export function clampSoc(pct: number): number {
  if (!Number.isFinite(pct)) return 0;
  return Math.max(0, Math.min(100, pct));
}

/**
 * Clamp start/end SoC to [0, 100] and reject invalid ranges where start >= end.
 */
export function validateSocRange(startSocPct: number, endSocPct: number): { start: number; end: number } {
  const start = clampSoc(startSocPct);
  const end = clampSoc(endSocPct);
  if (start >= end) {
    throw new RangeError(
      `Invalid SoC range: startSocPct (${start}%) must be strictly less than endSocPct (${end}%) after clamping to 0–100.`
    );
  }
  return { start, end };
}

/**
 * Exact grid energy drawn including grid-to-battery charging loss:
 *   E_grid = (Usable_kWh * (SoC_target - SoC_start)) / eta
 * Clamps SoC to 0–100 and rejects start >= end.
 */
export function calculateGridEnergyKwh(
  usableBatteryKwh: number,
  startSocPct: number,
  endSocPct: number,
  level: ChargerLevel
): { batteryKwh: number; gridKwh: number; lossKwh: number; efficiency: number; deltaSoc: number } {
  const { start: s, end: e } = validateSocRange(startSocPct, endSocPct);
  const deltaSoc = (e - s) / 100;
  const efficiency = CHARGING_EFFICIENCY[level];
  const batteryKwh = usableBatteryKwh * deltaSoc;
  const gridKwh = efficiency > 0 ? batteryKwh / efficiency : 0;
  const lossKwh = gridKwh - batteryKwh;
  return { batteryKwh, gridKwh, lossKwh, efficiency, deltaSoc };
}

/**
 * Compute DC Fast charging time with realistic two-stage CV taper above 80% SoC.
 * Anchored directly to the vehicle's official 10-80% DC fast charge time.
 * Clamps SoC to 0–100 and rejects start >= end.
 */
export function calculateDcChargeMinutes(
  usableBatteryKwh: number,
  startSocPct: number,
  endSocPct: number,
  dc10To80Min: number,
  stationMaxKw = 250,
  vehicleMaxDcKw = 250
): {
  totalMinutes: number;
  timeTo80Minutes: number;
  timeAbove80Minutes: number;
  avgEffectiveKw: number;
  taperApplied: boolean;
  taperSummary: {
    fraction80To90: number;
    fraction90To100: number;
    plateauCRate: number;
    above80AvgCRate: number;
  };
  segments: { below10: number; from10To80: number; from80To90: number; from90To100: number };
} {
  const { start: s, end: e } = validateSocRange(startSocPct, endSocPct);
  if (usableBatteryKwh <= 0) {
    return {
      totalMinutes: 0,
      timeTo80Minutes: 0,
      timeAbove80Minutes: 0,
      avgEffectiveKw: 0,
      taperApplied: false,
      taperSummary: {
        fraction80To90: DC_TAPER_FRACTIONS.from80To90,
        fraction90To100: DC_TAPER_FRACTIONS.from90To100,
        plateauCRate: 0,
        above80AvgCRate: 0,
      },
      segments: { below10: 0, from10To80: 0, from80To90: 0, from90To100: 0 },
    };
  }

  // Average battery-side power across 10->80% (70% of usable battery)
  const kwh10To80 = usableBatteryKwh * 0.7;
  const safe10To80Min = Math.max(10, dc10To80Min);
  const oemPlateauKw = kwh10To80 / (safe10To80Min / 60);

  // If the public DC charger itself is slower than the car's plateau (e.g. 50 kW station),
  // cap plateau speed at stationMaxKw * eta_dc.
  const stationCapBatteryKw = Math.max(20, Math.min(stationMaxKw, Math.max(vehicleMaxDcKw, stationMaxKw)) * CHARGING_EFFICIENCY.dc);
  const plateauKw = Math.min(oemPlateauKw, stationCapBatteryKw);

  const overlap = (a: number, b: number) => Math.max(0, Math.min(e, b) - Math.max(s, a)) / 100;

  const seg0To10Frac = overlap(0, 10);
  const seg10To80Frac = overlap(10, 80);
  const seg80To90Frac = overlap(80, 90);
  const seg90To100Frac = overlap(90, 100);

  // Segment average speeds (battery-side kW)
  const speed0To10 = plateauKw * 0.85;
  const speed10To80 = plateauKw;
  // Realistic lithium-ion CV taper above 80% SoC (38% plateau 80-90%, 17% plateau 90-100%)
  const speed80To90 = Math.min(plateauKw * DC_TAPER_FRACTIONS.from80To90, DC_TAPER_FRACTIONS.cap80To90Kw);
  const speed90To100 = Math.min(plateauKw * DC_TAPER_FRACTIONS.from90To100, DC_TAPER_FRACTIONS.cap90To100Kw);

  const min0To10 = seg0To10Frac > 0 ? ((usableBatteryKwh * seg0To10Frac) / speed0To10) * 60 : 0;
  const min10To80 = seg10To80Frac > 0 ? ((usableBatteryKwh * seg10To80Frac) / speed10To80) * 60 : 0;
  const min80To90 = seg80To90Frac > 0 ? ((usableBatteryKwh * seg80To90Frac) / speed80To90) * 60 : 0;
  const min90To100 = seg90To100Frac > 0 ? ((usableBatteryKwh * seg90To100Frac) / speed90To100) * 60 : 0;

  const timeTo80Minutes = min0To10 + min10To80;
  const timeAbove80Minutes = min80To90 + min90To100;
  const totalMinutes = timeTo80Minutes + timeAbove80Minutes;
  const totalBattKwh = usableBatteryKwh * ((e - s) / 100);
  const avgEffectiveKw = totalMinutes > 0 ? totalBattKwh / (totalMinutes / 60) : 0;

  const above80Frac = seg80To90Frac + seg90To100Frac;
  const above80AvgKw = timeAbove80Minutes > 0 ? (usableBatteryKwh * above80Frac) / (timeAbove80Minutes / 60) : 0;
  const plateauCRate = plateauKw / usableBatteryKwh;
  const above80AvgCRate = above80AvgKw / usableBatteryKwh;

  return {
    totalMinutes,
    timeTo80Minutes,
    timeAbove80Minutes,
    avgEffectiveKw,
    taperApplied: e > 80,
    taperSummary: {
      fraction80To90: DC_TAPER_FRACTIONS.from80To90,
      fraction90To100: DC_TAPER_FRACTIONS.from90To100,
      plateauCRate,
      above80AvgCRate,
    },
    segments: {
      below10: min0To10,
      from10To80: min10To80,
      from80To90: min80To90,
      from90To100: min90To100,
    },
  };
}

/**
 * Full charging session calculation for Level 1, Level 2, or DC Fast.
 */
export function calculateChargeSession(input: ChargeSessionInput): ChargeSessionResult {
  const weatherMode: WeatherMode = input.weatherMode ?? 'normal';
  const weatherMult = WEATHER_MULTIPLIERS[weatherMode].multiplier;
  const { batteryKwh, gridKwh, lossKwh, efficiency, deltaSoc } = calculateGridEnergyKwh(
    input.usableBatteryKwh,
    input.startSocPct,
    input.endSocPct,
    input.level
  );

  let effectivePowerKw = 0;
  let batteryPowerKw = 0;
  let isAcCappedByVehicle = false;
  let chargeHours = 0;
  let chargeMinutes = 0;
  let taperApplied = false;
  let timeTo80Minutes: number | undefined = undefined;
  let timeAbove80Minutes: number | undefined = undefined;
  let dcTaperSummary: ChargeSessionResult['dcTaperSummary'] = undefined;
  let dcSegmentMinutes: ChargeSessionResult['dcSegmentMinutes'] = undefined;

  if (input.level === 'dc') {
    const dc = calculateDcChargeMinutes(
      input.usableBatteryKwh,
      input.startSocPct,
      input.endSocPct,
      input.dc10To80Min ?? 32,
      input.evsePowerKw,
      input.vehicleMaxDcKw ?? 200
    );
    chargeMinutes = dc.totalMinutes;
    chargeHours = dc.totalMinutes / 60;
    effectivePowerKw = dc.avgEffectiveKw;
    batteryPowerKw = dc.avgEffectiveKw;
    taperApplied = dc.taperApplied;
    timeTo80Minutes = dc.timeTo80Minutes;
    timeAbove80Minutes = dc.timeAbove80Minutes;
    dcTaperSummary = dc.taperSummary;
    dcSegmentMinutes = dc.segments;
  } else {
    // AC charging (grid-side AC input convention per SAE J1772):
    // P_effective_AC = min(P_evse, P_vehicle_max_AC)
    // P_battery = P_effective_AC * eta
    // t_AC = (Usable_kWh * deltaSoC) / P_battery
    effectivePowerKw = Math.min(input.evsePowerKw, input.vehicleMaxAcKw);
    batteryPowerKw = effectivePowerKw * efficiency;
    isAcCappedByVehicle = input.evsePowerKw > input.vehicleMaxAcKw + 0.05;
    chargeHours = batteryPowerKw > 0 ? (input.usableBatteryKwh * deltaSoc) / batteryPowerKw : 0;
    chargeMinutes = chargeHours * 60;
  }

  // Keep full floating-point precision through all arithmetic; round money once at presentation.
  const totalCostDollars = gridKwh * input.rateDollarsPerKwh;
  const effectiveFullRangeMi = (input.epaRangeMi ?? 300) / weatherMult;
  const milesAdded = effectiveFullRangeMi * deltaSoc;
  const costPer100MiDollars = milesAdded > 0 ? (totalCostDollars / milesAdded) * 100 : 0;

  return {
    deltaSocFraction: deltaSoc,
    efficiency,
    batteryKwhAdded: batteryKwh,
    gridKwhDrawn: gridKwh,
    energyLostKwh: lossKwh,
    effectivePowerKw,
    batteryPowerKw,
    isAcCappedByVehicle,
    chargeHours,
    chargeMinutes,
    totalCostDollars,
    milesAdded,
    costPer100MiDollars,
    taperApplied,
    timeTo80Minutes,
    timeAbove80Minutes,
    dcTaperSummary,
    dcSegmentMinutes,
  };
}

/**
 * Calculate 1-year and 5-year EV (Home L2, Off-Peak TOU, DC Fast) vs Gas Rival costs.
 *
 * Per SAE J1634 / 40 CFR 600.116-12, official U.S. EPA `combE` (kWh/100 mi) is measured
 * wall-to-wheels from a 240V Level 2 EVSE and ALREADY includes ~10% Level 2 charging losses.
 * Therefore:
 *   - Home Level 2: uses EPA `combE` directly (no double-counting of eta_L2)
 *   - Home Level 1: scales by (eta_L2 / eta_L1) = 0.90 / 0.80 = 1.125x for extra L1 losses
 *   - DC Fast:      scales by (eta_L2 / eta_DC) = 0.90 / 0.93 = 0.9677x (bypasses onboard AC rectifier)
 *
 * Annual EV Cost (L2) = (annualMiles / 100) * effectiveKwhPer100Mi * kwhPrice
 * Annual Gas Cost     = (annualMiles / rivalMpg) * gasPrice
 */
export function calculateAnnualComparison(input: AnnualComparisonInput): AnnualComparisonResult {
  const weatherMode: WeatherMode = input.weatherMode ?? 'normal';
  const weatherMultiplier = WEATHER_MULTIPLIERS[weatherMode].multiplier;
  const effectiveKwhPer100Mi = input.epaCombKwhPer100Mi * weatherMultiplier;

  const dcRate = input.dcRateDollarsPerKwh ?? DEFAULT_DC_FAST_RATE_DOLLARS;
  // EPA combE is wall-to-wheels on 240V L2 (already includes L2 charging losses)
  const annualGridKwhL2 = (input.annualMiles / 100) * effectiveKwhPer100Mi;
  const annualGridKwhL1 = annualGridKwhL2 * (CHARGING_EFFICIENCY.l2 / CHARGING_EFFICIENCY.l1);
  const annualGridKwhDc = annualGridKwhL2 * (CHARGING_EFFICIENCY.l2 / CHARGING_EFFICIENCY.dc);

  const annualHomeL1Cost = annualGridKwhL1 * input.homeRateDollarsPerKwh;
  const annualHomeL2Cost = annualGridKwhL2 * input.homeRateDollarsPerKwh;
  const annualTouL2Cost = annualGridKwhL2 * input.touRateDollarsPerKwh;
  const annualDcFastCost = annualGridKwhDc * dcRate;
  const annualGasCost = input.rivalMpg > 0 ? (input.annualMiles / input.rivalMpg) * input.gasPricePerGallon : 0;

  const annualSavingsHomeVsGas = annualGasCost - annualHomeL2Cost;
  const annualSavingsTouVsGas = annualGasCost - annualTouL2Cost;
  const annualSavingsDcVsGas = annualGasCost - annualDcFastCost;

  const scale100 = input.annualMiles > 0 ? 100 / input.annualMiles : 0;

  return {
    weatherMultiplier,
    effectiveKwhPer100Mi,
    annualGridKwhL1,
    annualGridKwhL2,
    annualGridKwhDc,
    annualHomeL1Cost,
    annualHomeL2Cost,
    annualTouL2Cost,
    annualDcFastCost,
    annualGasCost,
    annualSavingsHomeVsGas,
    annualSavingsTouVsGas,
    annualSavingsDcVsGas,
    fiveYearHomeL2Cost: annualHomeL2Cost * 5,
    fiveYearTouL2Cost: annualTouL2Cost * 5,
    fiveYearDcFastCost: annualDcFastCost * 5,
    fiveYearGasCost: annualGasCost * 5,
    fiveYearSavingsHomeVsGas: annualSavingsHomeVsGas * 5,
    fiveYearSavingsTouVsGas: annualSavingsTouVsGas * 5,
    homeCostPer100Mi: annualHomeL2Cost * scale100,
    touCostPer100Mi: annualTouL2Cost * scale100,
    dcCostPer100Mi: annualDcFastCost * scale100,
    gasCostPer100Mi: annualGasCost * scale100,
  };
}

/**
 * Match a vehicle's max onboard AC charger (kW) to the optimal NEC-compliant home EVSE & circuit breaker.
 */
export function recommendHomeCharger(vehicle: Pick<VehicleSpec, 'shortName' | 'maxAcKw' | 'usableBatteryKwh'>): HomeChargerRecommendation {
  if (vehicle.maxAcKw >= 18.0) {
    return {
      recommendedAmps: 80,
      recommendedKw: 19.2,
      requiredBreakerAmps: 100,
      wiringType: 'Hardwired 100A circuit (or 48A on 60A circuit for budget installs)',
      headline: '80A Hardwired (19.2 kW) — or 48A (11.5 kW) Value Option',
      explanation: `The ${vehicle.shortName} supports up to ${vehicle.maxAcKw.toFixed(1)} kW AC charging. An 80A hardwired station on a 100A breaker unlocks peak overnight recharge speed for its ${vehicle.usableBatteryKwh.toFixed(0)} kWh battery, while a 48A charger on a 60A breaker remains sufficient for daily commuting.`,
    };
  }
  if (vehicle.maxAcKw >= 10.5) {
    return {
      recommendedAmps: 48,
      recommendedKw: 11.5,
      requiredBreakerAmps: 60,
      wiringType: 'Hardwired 60A circuit (NEC 125% continuous load rule)',
      headline: '48A Hardwired Level 2 Charger (11.5 kW on 60A Breaker)',
      explanation: `With a ${vehicle.maxAcKw.toFixed(1)} kW onboard AC charger, a 48A hardwired EVSE on a 60A circuit hits 100% of the ${vehicle.shortName}'s AC capability. If you already have a NEMA 14-50 outlet on a 50A breaker, a 40A plug-in charger (9.6 kW) is the NEC-compliant plug-in maximum.`,
    };
  }
  if (vehicle.maxAcKw >= 9.0) {
    return {
      recommendedAmps: 40,
      recommendedKw: 9.6,
      requiredBreakerAmps: 50,
      wiringType: '50A circuit (NEMA 14-50 outlet or hardwired)',
      headline: '40A Level 2 Charger (9.6 kW on 50A Breaker)',
      explanation: `The ${vehicle.shortName}'s onboard AC inverter tops out at ${vehicle.maxAcKw.toFixed(1)} kW, matching a 40A charger on a 50A circuit exactly. Paying extra for a 48A or 80A unit will not speed up charging on this vehicle.`,
    };
  }
  return {
    recommendedAmps: 32,
    recommendedKw: 7.7,
    requiredBreakerAmps: 40,
    wiringType: '40A circuit (NEMA 14-50 or hardwired)',
    headline: '32A Level 2 Charger (7.7 kW on 40A Breaker)',
    explanation: `Because the ${vehicle.shortName}'s onboard AC charger is limited to ${vehicle.maxAcKw.toFixed(1)} kW, a 32A EVSE on a 40A circuit already delivers full AC charging speed without overspending on heavier copper wire or a 60A breaker.`,
  };
}

export function formatDuration(hours: number): string {
  if (!Number.isFinite(hours) || hours <= 0) return '0 min';
  const totalMinutes = Math.round(hours * 60);
  if (totalMinutes < 60) return `${totalMinutes} min`;
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return m === 0 ? `${h} hr` : `${h} hr ${m} min`;
}

/** Round monetary output once at the end to exact decimal places (default 2 cents). */
export function roundUsd(amount: number, decimals = 2): number {
  if (!Number.isFinite(amount)) return 0;
  const factor = 10 ** decimals;
  return Math.round((amount + Number.EPSILON) * factor) / factor;
}

export function formatCurrency(amount: number, decimals = 2): string {
  if (!Number.isFinite(amount)) return '$0.00';
  const rounded = roundUsd(amount, decimals);
  const abs = Math.abs(rounded);
  const formatted = abs.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return rounded < 0 ? `-$${formatted}` : `$${formatted}`;
}

export function formatCentsPerKwh(cents: number, decimals = 2): string {
  if (!Number.isFinite(cents)) return '0.00¢/kWh';
  return `${cents.toFixed(decimals)}¢/kWh`;
}

export function formatGasPrice(dollarsPerGallon: number): string {
  if (!Number.isFinite(dollarsPerGallon)) return '$0.00/gal';
  return `${formatCurrency(dollarsPerGallon, 2)}/gal`;
}
