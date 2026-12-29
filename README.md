# VoltCurve EV Math

Open-source TypeScript math library for calculating real-world U.S. electric vehicle (EV)
charging costs, Level 1 / Level 2 / DC Fast charging durations, grid-to-battery efficiency
losses, winter cold-weather penalties, and 1-year / 5-year gasoline savings.

**Live Calculator & 50-State Dataset:** https://voltcurve.com/  
**Full Engineering Methodology:** https://voltcurve.com/methodology/  
**Machine-Readable 50-State JSON:** https://voltcurve.com/data/states-summary.json

## Why This Exists

Simple `battery_kWh × $/kWh` formulas understate real home EV charging costs by 10% to 20%
because they ignore onboard AC-to-DC conversion heat losses, auxiliary loads, DC
fast-charging taper curves above 80% SoC, and cold-weather range degradation.

This module implements deterministic engineering formulas used across **VoltCurve's** 40
EV models and 50 U.S. state (+ DC) electricity rate pages.

## Core Formulas

### 1. Grid Energy & Efficiency Loss

```math
E_{\text{grid}} = \frac{\text{Usable kWh} \times (\text{SoC}_{\text{target}} - \text{SoC}_{\text{start}})}{\eta}
```

- **Level 1 (120V AC / ~1.44 kW):** `η = 0.80` (20% total loss)
- **Level 2 (240V AC / 32A–48A):** `η = 0.90` (10% total loss; both `P_EVSE` and `P_vehicle_max_AC` follow the **SAE J1772 grid-side AC input convention**, so battery-side power is `min(P_EVSE, P_vehicle_max_AC) × η` — pinned by boundary unit test: `32A EVSE (7.68 kW)` + `48A OBC (11.52 kW)` = `6.912 kW` battery-side)
- **DC Fast Charging (150–350 kW):** `η = 0.93` with a two-segment CV **power** taper above 80% SoC (applied to battery-side power, not duration: `38%` of plateau power 80–90% capped at 55 kW, `17%` of plateau power 90–100% capped at 25 kW, computed against each vehicle's `usableBatteryKwh`), exposing `timeTo80Minutes`, `timeAbove80Minutes`, and implied above-80% `C-rate` (`dcTaperSummary.above80AvgCRate`)
- **Annual EPA `combE` Note (SAE J1634):** Official U.S. EPA `kWh/100 mi` ratings are already measured wall-to-wheels on 240V Level 2; `calculateAnnualComparison` uses EPA `combE` directly for Level 2 (preventing double-counting), applying only the relative efficiency factor `0.90 / 0.80` for Level 1 and `0.90 / 0.93` for DC Fast.
- **Input Validation & Monetary Rounding:** SoC inputs are clamped to `0–100` with strict `RangeError` rejection if `start >= end`; intermediate values stay full floating-point and currency is rounded once at final display (`roundUsd` / `formatCurrency`).

### 2. Cold-Weather Consumption Multipliers

- **68°F / 20°C (Normal):** `1.00×`
- **32°F / 0°C (Freezing):** `1.22×` (~18% range reduction — aligns with [Recurrent Auto's 10,000+ EV Winter Range Study](https://www.recurrentauto.com/research/winter-ev-range-loss))
- **14°F / −10°C (Deep Winter):** `1.38×` (~28% range reduction — grounded in [NAF / Motor.no El Prix Winter Tests](https://www.naf.no/elbil/elprix) and [AAA 2019 Cold-Weather EV Range Testing](https://newsroom.aaa.com/2019/02/cold-weather-reduces-electric-vehicle-range/))

## Quick Usage

```ts
import { calculateChargeSession, calculateAnnualComparison } from './src/evMath.ts';

// Example: 75 kWh EV charging 20% -> 80% on 48A Level 2 @ $0.3278/kWh
const session = calculateChargeSession({
  usableBatteryKwh: 75,
  startSocPct: 20,
  endSocPct: 80,
  level: 'l2',
  evsePowerKw: 11.52,
  vehicleMaxAcKw: 11.5,
  rateDollarsPerKwh: 0.3278,
  epaRangeMi: 311,
  weatherMode: 'normal',
});

console.log({
  gridKwhDrawn: session.gridKwhDrawn.toFixed(1),   // 50.0 kWh (45 battery + 5.0 loss)
  totalCostUsd: session.totalCostDollars.toFixed(2),
  chargeHours: session.chargeHours.toFixed(2),
});
```

Run the included unit tests (Node.js 22+, zero external dependencies):

```bash
npm test
```

## Public-Domain Data Sources

Live state and vehicle pages on [VoltCurve](https://voltcurve.com) combine:
- **U.S. EPA FuelEconomy.gov** (`vehicles.csv.zip`) — official EV efficiency (`kWh/100 mi`), MPGe, and EPA range
- **U.S. Energy Information Administration (EIA) API v2** — monthly state residential electricity rates (`¢/kWh`, `sectorid=RES`) and weekly retail regular gasoline prices (`$/gal`)

Explore by state ([California](https://voltcurve.com/states/california/), [Texas](https://voltcurve.com/states/texas/), [Illinois](https://voltcurve.com/states/illinois/), [all 50 states](https://voltcurve.com/states/)) or by model ([Tesla Model Y](https://voltcurve.com/cars/tesla-model-y/), [Hyundai Ioniq 5](https://voltcurve.com/cars/hyundai-ioniq-5/), [all 40 EVs](https://voltcurve.com/cars/)).

## License

MIT — feel free to reuse the formulas with attribution.
