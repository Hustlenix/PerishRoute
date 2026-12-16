import {
  computeRemainingEdibleMinutes,
  FOOD_CATEGORY_META,
  isColdChainCompliant,
  simulateDropLifecycle,
} from './perishDecay';
import type {
  DispatchPlan,
  GeoPoint,
  RecipientShelter,
  RejectedDrop,
  RescueAuditRecord,
  RescueVehicle,
  RouteStop,
  SolverStrategy,
  StrategyComparison,
  SurplusDrop,
  VehicleRoute,
} from './types';

const URBAN_TORTUOSITY = 1.22;
const STOP_DWELL_MIN = 4;

export function travelDistanceKm(a: GeoPoint, b: GeoPoint): number {
  return Math.hypot(a.x - b.x, a.y - b.y) * URBAN_TORTUOSITY;
}

export function travelMinutes(distKm: number, speedKmh: number): number {
  return (distKm / Math.max(10, speedKmh)) * 60 + STOP_DWELL_MIN;
}

interface VehicleSimState {
  vehicle: RescueVehicle;
  coords: GeoPoint;
  timeMin: number;
  loadKg: number;
  peakLoadKg: number;
  totalDistanceKm: number;
  stops: RouteStop[];
  carriedDrops: Array<{ drop: SurplusDrop; pickupMin: number; shelterId: string }>;
  rescuedMassKg: number;
  spoiledMassKg: number;
}

function chooseBestShelter(
  drop: SurplusDrop,
  fromCoords: GeoPoint,
  shelters: RecipientShelter[],
  remainingShelterCap: Map<string, number>,
  strategy: SolverStrategy
): RecipientShelter | null {
  const req = FOOD_CATEGORY_META[drop.category].requiredStorage;
  const candidates = shelters.filter((s) => (remainingShelterCap.get(s.id) ?? 0) >= drop.massKg);
  if (candidates.length === 0) return null;

  let best: RecipientShelter | null = null;
  let bestScore = -Infinity;

  for (const s of candidates) {
    const dist = travelDistanceKm(fromCoords, s.coords);
    if (strategy === 'naive_distance') {
      const score = -dist;
      if (score > bestScore) {
        bestScore = score;
        best = s;
      }
    } else {
      const storageMatch =
        req === 'refrigerated'
          ? s.acceptsCold
            ? 12
            : -25
          : req === 'insulated_hot'
            ? s.acceptsHot
              ? 12
              : -25
            : 2;
      const score = storageMatch + s.urgentNeedFactor * 4 - dist * 1.4;
      if (score > bestScore) {
        bestScore = score;
        best = s;
      }
    }
  }
  return best;
}

function flushCarriedDrops(state: VehicleSimState, clockMin: number, sheltersById: Map<string, RecipientShelter>) {
  // 2-opt / nearest-neighbor drop-off ordering for carried cargo
  const pending = [...state.carriedDrops];
  while (pending.length > 0) {
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < pending.length; i++) {
      const sh = sheltersById.get(pending[i].shelterId)!;
      const d = travelDistanceKm(state.coords, sh.coords);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }

    const item = pending.splice(bestIdx, 1)[0];
    const shelter = sheltersById.get(item.shelterId)!;
    const legDist = travelDistanceKm(state.coords, shelter.coords);
    const arrivalMin = state.timeMin + travelMinutes(legDist, state.vehicle.speedKmh);

    const sim = simulateDropLifecycle(item.drop, clockMin, item.pickupMin, arrivalMin, state.vehicle);
    state.totalDistanceKm += legDist;
    state.timeMin = arrivalMin;
    state.coords = shelter.coords;
    state.loadKg = Math.max(0, state.loadKg - item.drop.massKg);

    if (sim.isEdibleOnArrival) {
      state.rescuedMassKg += item.drop.massKg;
    } else {
      state.spoiledMassKg += item.drop.massKg;
    }

    state.stops.push({
      id: `stop-drop-${item.drop.id}-${state.stops.length}`,
      kind: 'dropoff',
      dropId: item.drop.id,
      shelterId: shelter.id,
      locationName: shelter.name,
      coords: shelter.coords,
      arrivalMin: Number(arrivalMin.toFixed(1)),
      freshnessAtStopPct: sim.freshnessAtDeliveryPct,
      massDeltaKg: -item.drop.massKg,
      loadAfterKg: state.loadKg,
      coldChainCompliant: sim.coldChainCompliant,
      spoiledOnArrival: !sim.isEdibleOnArrival,
    });
  }
  state.carriedDrops = [];
}

/**
 * Computes a complete city-wide dispatch plan using either:
 * - 'naive_distance': distance-only greedy assignment ignoring Q10 urgency and refrigeration fit
 * - 'decay_aware': urgency-weighted CVRPTW with cold-chain enforcement and multi-stop batching
 */
export function solveDispatchPlan(params: {
  drops: SurplusDrop[];
  vehicles: RescueVehicle[];
  shelters: RecipientShelter[];
  clockMin: number;
  strategy: SolverStrategy;
}): DispatchPlan {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const { drops, vehicles, shelters, clockMin, strategy } = params;

  const activeVehicles = vehicles.filter((v) => v.active);
  const sheltersById = new Map(shelters.map((s) => [s.id, s]));
  const remainingShelterCap = new Map(shelters.map((s) => [s.id, s.capacityKg]));

  const states: VehicleSimState[] = activeVehicles.map((v) => ({
    vehicle: v,
    coords: v.depotCoords,
    timeMin: clockMin,
    loadKg: 0,
    peakLoadKg: 0,
    totalDistanceKm: 0,
    stops: [],
    carriedDrops: [],
    rescuedMassKg: 0,
    spoiledMassKg: 0,
  }));

  const rejectedDrops: RejectedDrop[] = [];

  if (states.length === 0) {
    for (const d of drops) {
      rejectedDrops.push({
        dropId: d.id,
        donorName: d.donorName,
        itemSummary: d.itemSummary,
        massKg: d.massKg,
        reason: 'No active fleet vehicles online',
      });
    }
  } else if (strategy === 'naive_distance') {
    // Naive baseline: FIFO queue -> nearest vehicle with load capacity -> direct dropoff to nearest shelter
    for (const drop of drops) {
      const remMin = computeRemainingEdibleMinutes(drop, clockMin);
      if (remMin <= 0) {
        rejectedDrops.push({
          dropId: drop.id,
          donorName: drop.donorName,
          itemSummary: drop.itemSummary,
          massKg: drop.massKg,
          reason: 'Already expired prior to dispatch',
        });
        continue;
      }

      // Pick nearest vehicle regardless of refrigeration or urgency
      let bestState: VehicleSimState | null = null;
      let bestDist = Infinity;
      for (const st of states) {
        if (st.vehicle.capacityKg < drop.massKg) continue;
        const d = travelDistanceKm(st.coords, drop.coords);
        if (d < bestDist) {
          bestDist = d;
          bestState = st;
        }
      }

      if (!bestState) {
        rejectedDrops.push({
          dropId: drop.id,
          donorName: drop.donorName,
          itemSummary: drop.itemSummary,
          massKg: drop.massKg,
          reason: 'Exceeds active vehicle load capacity',
        });
        continue;
      }

      const shelter = chooseBestShelter(drop, drop.coords, shelters, remainingShelterCap, 'naive_distance');
      if (!shelter) {
        rejectedDrops.push({
          dropId: drop.id,
          donorName: drop.donorName,
          itemSummary: drop.itemSummary,
          massKg: drop.massKg,
          reason: 'Insufficient shelter receiving capacity',
        });
        continue;
      }

      remainingShelterCap.set(shelter.id, (remainingShelterCap.get(shelter.id) ?? 0) - drop.massKg);

      const pickupDist = travelDistanceKm(bestState.coords, drop.coords);
      const pickupMin = bestState.timeMin + travelMinutes(pickupDist, bestState.vehicle.speedKmh);
      const preSim = simulateDropLifecycle(drop, clockMin, pickupMin, pickupMin, bestState.vehicle);

      bestState.totalDistanceKm += pickupDist;
      bestState.timeMin = pickupMin;
      bestState.coords = drop.coords;
      bestState.loadKg = drop.massKg;
      bestState.peakLoadKg = Math.max(bestState.peakLoadKg, bestState.loadKg);

      bestState.stops.push({
        id: `stop-pick-${drop.id}-${bestState.stops.length}`,
        kind: 'pickup',
        dropId: drop.id,
        shelterId: shelter.id,
        locationName: drop.donorName,
        coords: drop.coords,
        arrivalMin: Number(pickupMin.toFixed(1)),
        freshnessAtStopPct: preSim.freshnessAtPickupPct,
        massDeltaKg: drop.massKg,
        loadAfterKg: bestState.loadKg,
        coldChainCompliant: preSim.coldChainCompliant,
        spoiledOnArrival: false,
      });

      bestState.carriedDrops.push({ drop, pickupMin, shelterId: shelter.id });
      flushCarriedDrops(bestState, clockMin, sheltersById);
    }
  } else {
    // Decay-Aware CVRPTW: sort by Q10 urgency + CO2e value, match cold-chain equipment, batch pickups when viable
    const prioritized = [...drops].sort((a, b) => {
      const remA = computeRemainingEdibleMinutes(a, clockMin);
      const remB = computeRemainingEdibleMinutes(b, clockMin);
      const urgA = remA - (a.pickupWindowEndMin - clockMin) * 0.15;
      const urgB = remB - (b.pickupWindowEndMin - clockMin) * 0.15;
      if (Math.abs(urgA - urgB) > 8) return urgA - urgB;
      const valA = a.massKg * FOOD_CATEGORY_META[a.category].co2ePerKgAvoided;
      const valB = b.massKg * FOOD_CATEGORY_META[b.category].co2ePerKgAvoided;
      return valB - valA;
    });

    for (const drop of prioritized) {
      const remMin = computeRemainingEdibleMinutes(drop, clockMin);
      if (remMin <= 0) {
        rejectedDrops.push({
          dropId: drop.id,
          donorName: drop.donorName,
          itemSummary: drop.itemSummary,
          massKg: drop.massKg,
          reason: 'Expired at donor prior to dispatch',
        });
        continue;
      }

      const shelter = chooseBestShelter(drop, drop.coords, shelters, remainingShelterCap, 'decay_aware');
      if (!shelter) {
        rejectedDrops.push({
          dropId: drop.id,
          donorName: drop.donorName,
          itemSummary: drop.itemSummary,
          massKg: drop.massKg,
          reason: 'No shelter capacity left for batch size',
        });
        continue;
      }

      // Evaluate each active vehicle both as (A) direct continuation if carrying load or (B) after flushing cargo
      let chosenState: VehicleSimState | null = null;
      let chosenNeedsFlush = false;
      let bestScore = -Infinity;

      for (const st of states) {
        if (st.vehicle.capacityKg < drop.massKg) continue;

        const canBatch =
          st.carriedDrops.length > 0 &&
          st.carriedDrops.length < 2 &&
          st.loadKg + drop.massKg <= st.vehicle.capacityKg;

        // Option 1: batch onto current load if compatible and earlier cargo won't spoil
        if (canBatch) {
          const pDist = travelDistanceKm(st.coords, drop.coords);
          const pMin = st.timeMin + travelMinutes(pDist, st.vehicle.speedKmh);
          const dDist = travelDistanceKm(drop.coords, shelter.coords);
          const dMin = pMin + travelMinutes(dDist, st.vehicle.speedKmh);

          const simNew = simulateDropLifecycle(drop, clockMin, pMin, dMin, st.vehicle);
          const earlierOk = st.carriedDrops.every((c) => {
            const cSh = sheltersById.get(c.shelterId)!;
            const cDropMin = dMin + travelMinutes(travelDistanceKm(shelter.coords, cSh.coords), st.vehicle.speedKmh);
            return simulateDropLifecycle(c.drop, clockMin, c.pickupMin, cDropMin, st.vehicle).isEdibleOnArrival;
          });

          if (simNew.isEdibleOnArrival && earlierOk) {
            const compliantBonus = simNew.coldChainCompliant ? 60 : -15;
            const score = compliantBonus + simNew.freshnessAtDeliveryPct * 0.8 - (pDist + dDist) * 2.2;
            if (score > bestScore) {
              bestScore = score;
              chosenState = st;
              chosenNeedsFlush = false;
            }
          }
        }

        // Option 2: flush existing cargo first (if any), then pick up this drop cleanly
        let simStartCoords = st.coords;
        let simStartTime = st.timeMin;
        if (st.carriedDrops.length > 0) {
          // Approximate post-flush state cleanly
          const lastCarry = st.carriedDrops[st.carriedDrops.length - 1];
          const shLast = sheltersById.get(lastCarry.shelterId)!;
          const flushDist = travelDistanceKm(st.coords, shLast.coords);
          simStartTime += travelMinutes(flushDist, st.vehicle.speedKmh);
          simStartCoords = shLast.coords;
        }

        const pDist = travelDistanceKm(simStartCoords, drop.coords);
        const pMin = simStartTime + travelMinutes(pDist, st.vehicle.speedKmh);
        const dDist = travelDistanceKm(drop.coords, shelter.coords);
        const dMin = pMin + travelMinutes(dDist, st.vehicle.speedKmh);

        const sim = simulateDropLifecycle(drop, clockMin, pMin, dMin, st.vehicle);
        const compliantBonus = isColdChainCompliant(drop, st.vehicle) ? 65 : -20;
        const edibleBonus = sim.isEdibleOnArrival ? 140 : -180;
        const score =
          edibleBonus + compliantBonus + sim.freshnessAtDeliveryPct * 0.9 - (pDist + dDist) * 1.9;

        if (score > bestScore) {
          bestScore = score;
          chosenState = st;
          chosenNeedsFlush = st.carriedDrops.length > 0;
        }
      }

      if (!chosenState) {
        rejectedDrops.push({
          dropId: drop.id,
          donorName: drop.donorName,
          itemSummary: drop.itemSummary,
          massKg: drop.massKg,
          reason: 'No vehicle capacity available',
        });
        continue;
      }

      if (chosenNeedsFlush) {
        flushCarriedDrops(chosenState, clockMin, sheltersById);
      }

      remainingShelterCap.set(shelter.id, (remainingShelterCap.get(shelter.id) ?? 0) - drop.massKg);

      const pickupDist = travelDistanceKm(chosenState.coords, drop.coords);
      const pickupMin = chosenState.timeMin + travelMinutes(pickupDist, chosenState.vehicle.speedKmh);
      const preSim = simulateDropLifecycle(drop, clockMin, pickupMin, pickupMin, chosenState.vehicle);

      chosenState.totalDistanceKm += pickupDist;
      chosenState.timeMin = pickupMin;
      chosenState.coords = drop.coords;
      chosenState.loadKg += drop.massKg;
      chosenState.peakLoadKg = Math.max(chosenState.peakLoadKg, chosenState.loadKg);

      chosenState.stops.push({
        id: `stop-pick-${drop.id}-${chosenState.stops.length}`,
        kind: 'pickup',
        dropId: drop.id,
        shelterId: shelter.id,
        locationName: drop.donorName,
        coords: drop.coords,
        arrivalMin: Number(pickupMin.toFixed(1)),
        freshnessAtStopPct: preSim.freshnessAtPickupPct,
        massDeltaKg: drop.massKg,
        loadAfterKg: chosenState.loadKg,
        coldChainCompliant: preSim.coldChainCompliant,
        spoiledOnArrival: false,
      });

      chosenState.carriedDrops.push({ drop, pickupMin, shelterId: shelter.id });
    }

    for (const st of states) {
      if (st.carriedDrops.length > 0) {
        flushCarriedDrops(st, clockMin, sheltersById);
      }
    }
  }

  // Aggregate final metrics
  const dropById = new Map(drops.map((d) => [d.id, d]));
  let totalRescuedKg = 0;
  let totalSpoiledKg = 0;
  let totalMealsRescued = 0;
  let totalCo2eSavedKg = 0;
  let totalDistanceKm = 0;
  let compliantDropoffs = 0;
  let totalDropoffs = 0;
  let deliveryFreshnessSum = 0;

  for (const r of rejectedDrops) {
    totalSpoiledKg += r.massKg;
  }

  const routes: VehicleRoute[] = states.map((st) => {
    totalDistanceKm += st.totalDistanceKm;
    totalRescuedKg += st.rescuedMassKg;
    totalSpoiledKg += st.spoiledMassKg;

    for (const stop of st.stops) {
      if (stop.kind === 'dropoff') {
        totalDropoffs++;
        if (stop.coldChainCompliant) compliantDropoffs++;
        deliveryFreshnessSum += stop.freshnessAtStopPct;

        if (!stop.spoiledOnArrival) {
          const drop = dropById.get(stop.dropId);
          if (drop) {
            const meta = FOOD_CATEGORY_META[drop.category];
            totalMealsRescued += drop.massKg * meta.servingsPerKg;
            totalCo2eSavedKg += drop.massKg * meta.co2ePerKgAvoided;
          }
        }
      }
    }

    return {
      vehicleId: st.vehicle.id,
      callSign: st.vehicle.callSign,
      color: st.vehicle.color,
      stops: st.stops,
      totalDistanceKm: Number(st.totalDistanceKm.toFixed(1)),
      peakLoadKg: st.peakLoadKg,
      rescuedMassKg: st.rescuedMassKg,
      spoiledMassKg: st.spoiledMassKg,
      finishMin: Number(st.timeMin.toFixed(1)),
    };
  });

  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();

  return {
    strategy,
    clockMin,
    routes,
    rejectedDrops,
    totalRescuedKg: Number(totalRescuedKg.toFixed(1)),
    totalSpoiledKg: Number(totalSpoiledKg.toFixed(1)),
    totalMealsRescued: Math.round(totalMealsRescued),
    totalCo2eSavedKg: Number(totalCo2eSavedKg.toFixed(1)),
    totalDistanceKm: Number(totalDistanceKm.toFixed(1)),
    coldChainCompliancePct:
      totalDropoffs > 0 ? Math.round((compliantDropoffs / totalDropoffs) * 100) : 100,
    avgDeliveryFreshnessPct:
      totalDropoffs > 0 ? Number((deliveryFreshnessSum / totalDropoffs).toFixed(1)) : 0,
    solveTimeMs: Math.max(0.2, Number((t1 - t0).toFixed(1))),
  };
}

export function compareDispatchStrategies(params: {
  drops: SurplusDrop[];
  vehicles: RescueVehicle[];
  shelters: RecipientShelter[];
  clockMin: number;
  activeStrategy: SolverStrategy;
}): StrategyComparison {
  const optimizedPlan = solveDispatchPlan({ ...params, strategy: 'decay_aware' });
  const baselinePlan = solveDispatchPlan({ ...params, strategy: 'naive_distance' });
  const activePlan = params.activeStrategy === 'decay_aware' ? optimizedPlan : baselinePlan;

  const extraKgSaved = Number((optimizedPlan.totalRescuedKg - baselinePlan.totalRescuedKg).toFixed(1));
  const extraMealsSaved = optimizedPlan.totalMealsRescued - baselinePlan.totalMealsRescued;
  const extraCo2eKgSaved = Number(
    (optimizedPlan.totalCo2eSavedKg - baselinePlan.totalCo2eSavedKg).toFixed(1)
  );
  const spoilageReductionPct =
    baselinePlan.totalSpoiledKg > 0
      ? Math.round(
          ((baselinePlan.totalSpoiledKg - optimizedPlan.totalSpoiledKg) /
            baselinePlan.totalSpoiledKg) *
            100
        )
      : 0;

  return {
    activePlan,
    baselinePlan,
    optimizedPlan,
    extraKgSaved,
    extraMealsSaved,
    extraCo2eKgSaved,
    spoilageReductionPct,
  };
}

export function auditRecordsToCsv(records: RescueAuditRecord[]): string {
  const headers = [
    'ID',
    'Timestamp',
    'Scenario',
    'Strategy',
    'Rescued (kg)',
    'Spoiled (kg)',
    'Meals Rescued',
    'CO2e Saved (kg)',
    'Route Distance (km)',
    'Cold-Chain Compliance (%)',
    'Extra Saved vs Naive (kg)',
    'Active Fleet',
    'Stops',
  ];

  const escapeCsv = (val: string | number): string => {
    const str = String(val);
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const rows = records.map((r) => [
    r.id,
    new Date(r.timestamp).toISOString(),
    r.scenarioName,
    r.strategy,
    r.rescuedKg,
    r.spoiledKg,
    r.mealsRescued,
    r.co2eSavedKg,
    r.totalDistanceKm,
    r.coldChainCompliancePct,
    r.extraKgVsBaseline,
    r.activeVehicles,
    r.stopsCompleted,
  ]);

  return [headers.map(escapeCsv).join(','), ...rows.map((r) => r.map(escapeCsv).join(','))].join(
    '\n'
  );
}
