import type { FoodCategory, FoodCategoryMeta, RescueVehicle, SurplusDrop } from './types';

export const EDIBLE_FRESHNESS_CUTOFF_PCT = 35;

export const FOOD_CATEGORY_META: Record<FoodCategory, FoodCategoryMeta> = {
  dairy_cold: {
    id: 'dairy_cold',
    label: 'Chilled Dairy & Protein',
    shortLabel: 'Dairy / Cold',
    requiredStorage: 'refrigerated',
    refTempC: 4,
    baseShelfLifeMin: 420,
    q10: 2.05,
    servingsPerKg: 4.0,
    co2ePerKgAvoided: 4.25,
  },
  hot_prepared: {
    id: 'hot_prepared',
    label: 'Hot Prepared Meals',
    shortLabel: 'Hot Trays',
    requiredStorage: 'insulated_hot',
    refTempC: 16,
    baseShelfLifeMin: 300,
    q10: 2.15,
    servingsPerKg: 2.8,
    co2ePerKgAvoided: 3.4,
  },
  fresh_produce: {
    id: 'fresh_produce',
    label: 'Fresh Produce & Greens',
    shortLabel: 'Produce',
    requiredStorage: 'refrigerated',
    refTempC: 8,
    baseShelfLifeMin: 520,
    q10: 1.9,
    servingsPerKg: 3.2,
    co2ePerKgAvoided: 1.65,
  },
  bakery_ambient: {
    id: 'bakery_ambient',
    label: 'Bakery & Breads',
    shortLabel: 'Bakery',
    requiredStorage: 'ambient',
    refTempC: 20,
    baseShelfLifeMin: 680,
    q10: 1.5,
    servingsPerKg: 4.5,
    co2ePerKgAvoided: 1.45,
  },
  dry_pantry: {
    id: 'dry_pantry',
    label: 'Dry & Packaged Pantry',
    shortLabel: 'Dry Pantry',
    requiredStorage: 'ambient',
    refTempC: 22,
    baseShelfLifeMin: 1600,
    q10: 1.25,
    servingsPerKg: 5.0,
    co2ePerKgAvoided: 1.2,
  },
};

export function getDonorHoldingTempC(drop: SurplusDrop): number {
  const meta = FOOD_CATEGORY_META[drop.category];
  if (drop.coldStorageOnSite && meta.requiredStorage === 'refrigerated') {
    return meta.refTempC;
  }
  if (drop.coldStorageOnSite && meta.requiredStorage === 'insulated_hot') {
    return 14;
  }
  return drop.ambientTempC;
}

export function getVehicleTransitTempC(drop: SurplusDrop, vehicle: RescueVehicle): number {
  const meta = FOOD_CATEGORY_META[drop.category];
  if (meta.requiredStorage === 'refrigerated') {
    return vehicle.refrigerated ? 3.5 : drop.ambientTempC;
  }
  if (meta.requiredStorage === 'insulated_hot') {
    return vehicle.insulatedHot ? 10 : drop.ambientTempC + 6;
  }
  return drop.ambientTempC;
}

export function isColdChainCompliant(drop: SurplusDrop, vehicle: RescueVehicle): boolean {
  const req = FOOD_CATEGORY_META[drop.category].requiredStorage;
  if (req === 'refrigerated') return vehicle.refrigerated;
  if (req === 'insulated_hot') return vehicle.insulatedHot || vehicle.refrigerated;
  return true;
}

/**
 * Q10 thermal biological decay rate (% freshness lost per minute at tempC).
 */
export function computeDecayRatePerMin(category: FoodCategory, tempC: number): number {
  const meta = FOOD_CATEGORY_META[category];
  const baseRatePerMin = 100 / meta.baseShelfLifeMin;
  const multiplier = Math.pow(meta.q10, (tempC - meta.refTempC) / 10);
  return baseRatePerMin * Math.max(0.25, multiplier);
}

/**
 * Minutes remaining from clockMin until freshness reaches EDIBLE_FRESHNESS_CUTOFF_PCT (35%)
 * while waiting at donor site.
 */
export function computeRemainingEdibleMinutes(drop: SurplusDrop, clockMin: number): number {
  const holdingTemp = getDonorHoldingTempC(drop);
  const rate = computeDecayRatePerMin(drop.category, holdingTemp);
  const currentFreshness = Math.max(0, drop.initialFreshnessPct - rate * Math.max(0, clockMin));
  if (currentFreshness <= EDIBLE_FRESHNESS_CUTOFF_PCT) return 0;
  return Math.max(0, (currentFreshness - EDIBLE_FRESHNESS_CUTOFF_PCT) / rate);
}

export interface DropDecaySimulation {
  freshnessAtClockPct: number;
  freshnessAtPickupPct: number;
  freshnessAtDeliveryPct: number;
  coldChainCompliant: boolean;
  isEdibleOnArrival: boolean;
  failureReason: string | null;
}

export function simulateDropLifecycle(
  drop: SurplusDrop,
  clockMin: number,
  pickupMin: number,
  deliveryMin: number,
  vehicle: RescueVehicle
): DropDecaySimulation {
  const holdingTemp = getDonorHoldingTempC(drop);
  const holdingRate = computeDecayRatePerMin(drop.category, holdingTemp);
  const transitTemp = getVehicleTransitTempC(drop, vehicle);
  const transitRate = computeDecayRatePerMin(drop.category, transitTemp);

  const waitBeforePickup = Math.max(0, pickupMin - clockMin);
  const transitDuration = Math.max(0, deliveryMin - pickupMin);

  const freshnessAtClockPct = Math.max(0, drop.initialFreshnessPct - holdingRate * Math.max(0, clockMin));
  const freshnessAtPickupPct = Math.max(0, freshnessAtClockPct - holdingRate * waitBeforePickup);
  const freshnessAtDeliveryPct = Math.max(0, freshnessAtPickupPct - transitRate * transitDuration);

  const compliant = isColdChainCompliant(drop, vehicle);
  const missedWindow = pickupMin > drop.pickupWindowEndMin;
  const spoiled = freshnessAtDeliveryPct < EDIBLE_FRESHNESS_CUTOFF_PCT;

  let failureReason: string | null = null;
  if (missedWindow) {
    failureReason = `Missed donor window (${Math.round(pickupMin)}m > ${drop.pickupWindowEndMin}m)`;
  } else if (spoiled) {
    failureReason = compliant
      ? `Expired en route (${freshnessAtDeliveryPct.toFixed(0)}% < ${EDIBLE_FRESHNESS_CUTOFF_PCT}% cutoff)`
      : `Thermal spoilage without cold/hot hold (${freshnessAtDeliveryPct.toFixed(0)}%)`;
  }

  return {
    freshnessAtClockPct: Number(freshnessAtClockPct.toFixed(1)),
    freshnessAtPickupPct: Number(freshnessAtPickupPct.toFixed(1)),
    freshnessAtDeliveryPct: Number(freshnessAtDeliveryPct.toFixed(1)),
    coldChainCompliant: compliant,
    isEdibleOnArrival: !missedWindow && !spoiled,
    failureReason,
  };
}

export function buildDecayCurvePoints(
  drop: SurplusDrop,
  ambientVehicle: RescueVehicle,
  chilledVehicle: RescueVehicle,
  horizonMin = 180
): Array<{ minute: number; unchilledPct: number; refrigeratedPct: number }> {
  const points: Array<{ minute: number; unchilledPct: number; refrigeratedPct: number }> = [];
  for (let m = 0; m <= horizonMin; m += 15) {
    const unchilled = simulateDropLifecycle(drop, 0, 10, m, ambientVehicle).freshnessAtDeliveryPct;
    const chilled = simulateDropLifecycle(drop, 0, 10, m, chilledVehicle).freshnessAtDeliveryPct;
    points.push({
      minute: m,
      unchilledPct: unchilled,
      refrigeratedPct: chilled,
    });
  }
  return points;
}
