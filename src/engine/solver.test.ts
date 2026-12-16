import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeDecayRatePerMin,
  computeRemainingEdibleMinutes,
  simulateDropLifecycle,
} from './perishDecay';
import { BASE_SHELTERS, BASE_VEHICLES, CRISIS_SCENARIOS } from './seedNetwork';
import type { SurplusDrop } from './types';
import { auditRecordsToCsv, compareDispatchStrategies, solveDispatchPlan } from './vrpSolver';

test('Q10 thermal decay increases sharply at elevated temperatures', () => {
  const chilledRate = computeDecayRatePerMin('dairy_cold', 4);
  const heatwaveRate = computeDecayRatePerMin('dairy_cold', 34);
  assert.ok(heatwaveRate > chilledRate * 8, '30C rise should multiply Q10 decay more than 8x');
});

test('Refrigerated vehicle preserves dairy freshness vs unchilled ambient van', () => {
  const dairyDrop: SurplusDrop = {
    id: 'test-dairy',
    donorName: 'Test Dairy',
    neighborhood: 'North',
    coords: { x: 2, y: 2 },
    category: 'dairy_cold',
    itemSummary: 'Whole Milk',
    massKg: 50,
    initialFreshnessPct: 68,
    ambientTempC: 30,
    coldStorageOnSite: false,
    pickupWindowEndMin: 60,
  };

  const reefer = BASE_VEHICLES.find((v) => v.refrigerated)!;
  const ambient = BASE_VEHICLES.find((v) => !v.refrigerated && !v.insulatedHot)!;

  const simReefer = simulateDropLifecycle(dairyDrop, 0, 15, 50, reefer);
  const simAmbient = simulateDropLifecycle(dairyDrop, 0, 15, 50, ambient);

  assert.equal(simReefer.coldChainCompliant, true);
  assert.equal(simAmbient.coldChainCompliant, false);
  assert.ok(simReefer.freshnessAtDeliveryPct > simAmbient.freshnessAtDeliveryPct);
});

test('computeRemainingEdibleMinutes accurately tracks countdown to 35% cutoff', () => {
  const drop = CRISIS_SCENARIOS[0].drops[0];
  const t0 = computeRemainingEdibleMinutes(drop, 0);
  const t20 = computeRemainingEdibleMinutes(drop, 20);
  assert.ok(t0 > 0);
  assert.ok(t20 < t0);
});

test('Decay-aware CVRPTW solver outperforms naive distance baseline on Heatwave crisis', () => {
  const heatwave = CRISIS_SCENARIOS.find((s) => s.id === 'heatwave-failure')!;
  const cmp = compareDispatchStrategies({
    drops: heatwave.drops,
    vehicles: heatwave.vehicles,
    shelters: heatwave.shelters,
    clockMin: heatwave.clockMin,
    activeStrategy: 'decay_aware',
  });

  assert.ok(
    cmp.optimizedPlan.totalRescuedKg >= cmp.baselinePlan.totalRescuedKg,
    `Expected decay-aware (${cmp.optimizedPlan.totalRescuedKg} kg) >= naive (${cmp.baselinePlan.totalRescuedKg} kg)`
  );
  assert.ok(
    cmp.optimizedPlan.coldChainCompliancePct >= cmp.baselinePlan.coldChainCompliancePct,
    'Decay-aware solver should maintain equal or higher cold-chain compliance'
  );
});

test('Taking all vehicles offline rejects all pending drops with explicit reason', () => {
  const scenario = CRISIS_SCENARIOS[0];
  const offlineFleet = scenario.vehicles.map((v) => ({ ...v, active: false }));
  const plan = solveDispatchPlan({
    drops: scenario.drops,
    vehicles: offlineFleet,
    shelters: scenario.shelters,
    clockMin: 0,
    strategy: 'decay_aware',
  });

  assert.equal(plan.totalRescuedKg, 0);
  assert.equal(plan.rejectedDrops.length, scenario.drops.length);
  assert.equal(plan.rejectedDrops[0].reason, 'No active fleet vehicles online');
});

test('Exceeding shelter capacity triggers clean capacity rejection rather than negative overflow', () => {
  const scenario = CRISIS_SCENARIOS[0];
  const tinyShelters = BASE_SHELTERS.map((s) => ({ ...s, capacityKg: 30 }));
  const plan = solveDispatchPlan({
    drops: scenario.drops,
    vehicles: scenario.vehicles,
    shelters: tinyShelters,
    clockMin: 0,
    strategy: 'decay_aware',
  });

  assert.ok(plan.rejectedDrops.length === scenario.drops.length);
});

test('auditRecordsToCsv produces valid RFC-style CSV output', () => {
  const csv = auditRecordsToCsv([
    {
      id: 'rec-1',
      timestamp: 1700000000000,
      scenarioName: 'Test, Rush',
      strategy: 'decay_aware',
      rescuedKg: 420,
      spoiledKg: 12,
      mealsRescued: 1500,
      co2eSavedKg: 1120.5,
      totalDistanceKm: 34.2,
      coldChainCompliancePct: 95,
      extraKgVsBaseline: 85,
      activeVehicles: 4,
      stopsCompleted: 12,
    },
  ]);

  const lines = csv.split('\n');
  assert.equal(lines.length, 2);
  assert.ok(lines[1].includes('"Test, Rush"'));
  assert.ok(lines[1].includes('1120.5'));
});
