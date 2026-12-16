import { useEffect, useMemo, useState } from 'react';
import { DispatchMapView } from './components/DispatchMapView';
import { FleetSheltersView } from './components/FleetSheltersView';
import { ImpactLedgerView } from './components/ImpactLedgerView';
import { SurplusQueueView } from './components/SurplusQueueView';
import { TopBar, type AppView } from './components/TopBar';
import { CRISIS_SCENARIOS } from './engine/seedNetwork';
import type {
  RecipientShelter,
  RescueAuditRecord,
  RescueVehicle,
  SolverStrategy,
  SurplusDrop,
} from './engine/types';
import { auditRecordsToCsv, compareDispatchStrategies } from './engine/vrpSolver';
import {
  clearAuditLedger,
  initializeAndLoadWorkspace,
  persistWorkspaceSnapshot,
  restoreSeedAuditLedger,
  saveAuditRecord,
} from './services/rescueDb';

export default function App() {
  const [activeView, setActiveView] = useState<AppView>('dispatch');
  const [isLoaded, setIsLoaded] = useState(false);

  const [scenarioId, setScenarioId] = useState<string>(CRISIS_SCENARIOS[0].id);
  const [strategy, setStrategy] = useState<SolverStrategy>('decay_aware');
  const [clockMin, setClockMin] = useState<number>(0);
  const [drops, setDrops] = useState<SurplusDrop[]>(CRISIS_SCENARIOS[0].drops);
  const [vehicles, setVehicles] = useState<RescueVehicle[]>(CRISIS_SCENARIOS[0].vehicles);
  const [shelters, setShelters] = useState<RecipientShelter[]>(CRISIS_SCENARIOS[0].shelters);
  const [auditRecords, setAuditRecords] = useState<RescueAuditRecord[]>([]);

  useEffect(() => {
    let mounted = true;
    initializeAndLoadWorkspace().then((state) => {
      if (!mounted) return;
      setScenarioId(state.scenarioId);
      setStrategy(state.strategy);
      setClockMin(state.clockMin);
      setDrops(state.drops);
      setVehicles(state.vehicles);
      setShelters(state.shelters);
      setAuditRecords(state.auditRecords);
      setIsLoaded(true);
    });
    return () => {
      mounted = false;
    };
  }, []);

  const comparison = useMemo(
    () =>
      compareDispatchStrategies({
        drops,
        vehicles,
        shelters,
        clockMin,
        activeStrategy: strategy,
      }),
    [drops, vehicles, shelters, clockMin, strategy]
  );

  const activeScenario =
    CRISIS_SCENARIOS.find((s) => s.id === scenarioId) ?? CRISIS_SCENARIOS[0];

  const handleSelectScenario = (id: string) => {
    const preset = CRISIS_SCENARIOS.find((s) => s.id === id) ?? CRISIS_SCENARIOS[0];
    setScenarioId(preset.id);
    setClockMin(preset.clockMin);
    setDrops(preset.drops.map((d) => ({ ...d, coords: { ...d.coords } })));
    setVehicles(preset.vehicles.map((v) => ({ ...v, depotCoords: { ...v.depotCoords } })));
    setShelters(preset.shelters.map((s) => ({ ...s, coords: { ...s.coords } })));
    persistWorkspaceSnapshot({
      scenarioId: preset.id,
      clockMin: preset.clockMin,
      drops: preset.drops,
      vehicles: preset.vehicles,
      shelters: preset.shelters,
    });
  };

  const handleChangeStrategy = (next: SolverStrategy) => {
    setStrategy(next);
    persistWorkspaceSnapshot({ strategy: next });
  };

  const handleAdvanceClock = (deltaMin: number) => {
    const next = clockMin + deltaMin;
    setClockMin(next);
    persistWorkspaceSnapshot({ clockMin: next });
  };

  const handleResetClock = () => {
    setClockMin(0);
    persistWorkspaceSnapshot({ clockMin: 0 });
  };

  const handleAddDrop = (drop: SurplusDrop) => {
    const nextDrops = [drop, ...drops];
    setDrops(nextDrops);
    persistWorkspaceSnapshot({ drops: nextDrops });
  };

  const handleDeleteDrop = (id: string) => {
    const nextDrops = drops.filter((d) => d.id !== id);
    setDrops(nextDrops);
    persistWorkspaceSnapshot({ drops: nextDrops });
  };

  const handleUpdateVehicle = (updated: RescueVehicle) => {
    const nextVehicles = vehicles.map((v) => (v.id === updated.id ? updated : v));
    setVehicles(nextVehicles);
    persistWorkspaceSnapshot({ vehicles: nextVehicles });
  };

  const handleUpdateShelter = (updated: RecipientShelter) => {
    const nextShelters = shelters.map((s) => (s.id === updated.id ? updated : s));
    setShelters(nextShelters);
    persistWorkspaceSnapshot({ shelters: nextShelters });
  };

  const handleCommitDispatchBatch = async () => {
    const plan = comparison.activePlan;
    const stopsCompleted = plan.routes.reduce((sum, r) => sum + r.stops.length, 0);
    const rec: RescueAuditRecord = {
      id: `aud-${Date.now()}`,
      timestamp: Date.now(),
      scenarioName: activeScenario.name,
      strategy: plan.strategy,
      rescuedKg: plan.totalRescuedKg,
      spoiledKg: plan.totalSpoiledKg,
      mealsRescued: plan.totalMealsRescued,
      co2eSavedKg: plan.totalCo2eSavedKg,
      totalDistanceKm: plan.totalDistanceKm,
      coldChainCompliancePct: plan.coldChainCompliancePct,
      extraKgVsBaseline:
        plan.strategy === 'decay_aware' ? comparison.extraKgSaved : 0,
      activeVehicles: vehicles.filter((v) => v.active).length,
      stopsCompleted,
    };
    await saveAuditRecord(rec);
    setAuditRecords((prev) => [rec, ...prev]);
  };

  const handleClearLedger = async () => {
    await clearAuditLedger();
    setAuditRecords([]);
  };

  const handleRestoreSeedLedger = async () => {
    const fresh = await restoreSeedAuditLedger();
    setAuditRecords(fresh);
  };

  const handleExportCsv = () => {
    if (auditRecords.length === 0) return;
    const csv = auditRecordsToCsv(auditRecords);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `perishroute-rescue-ledger-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleNavigate = (view: AppView) => {
    setActiveView(view);
    window.scrollTo({ top: 0, behavior: 'instant' });
  };

  return (
    <div className="min-h-screen bg-[#F4F4F0] text-[#141615]">
      <TopBar
        activeView={activeView}
        onNavigate={handleNavigate}
        onExportCsv={handleExportCsv}
        auditCount={auditRecords.length}
      />

      <main>
        {!isLoaded ? (
          <div className="mx-auto max-w-[1440px] px-4 py-10 sm:px-6 lg:px-8">
            <div className="h-96 animate-pulse rounded-[4px] border border-[#DCDCD4] bg-[#FFFFFF]" />
          </div>
        ) : activeView === 'dispatch' ? (
          <DispatchMapView
            scenarioId={scenarioId}
            strategy={strategy}
            clockMin={clockMin}
            drops={drops}
            vehicles={vehicles}
            shelters={shelters}
            comparison={comparison}
            onSelectScenario={handleSelectScenario}
            onChangeStrategy={handleChangeStrategy}
            onAdvanceClock={handleAdvanceClock}
            onResetClock={handleResetClock}
            onInjectUrgentDrop={handleAddDrop}
            onCommitDispatchBatch={handleCommitDispatchBatch}
          />
        ) : activeView === 'queue' ? (
          <SurplusQueueView
            drops={drops}
            clockMin={clockMin}
            defaultAmbientTempC={activeScenario.ambientTempC}
            plan={comparison.activePlan}
            onAddDrop={handleAddDrop}
            onDeleteDrop={handleDeleteDrop}
          />
        ) : activeView === 'fleet' ? (
          <FleetSheltersView
            vehicles={vehicles}
            shelters={shelters}
            onUpdateVehicle={handleUpdateVehicle}
            onUpdateShelter={handleUpdateShelter}
            onResetDefaults={() => handleSelectScenario(scenarioId)}
          />
        ) : (
          <ImpactLedgerView
            records={auditRecords}
            onClearLedger={handleClearLedger}
            onRestoreSeedLedger={handleRestoreSeedLedger}
            onGoToDispatch={() => handleNavigate('dispatch')}
          />
        )}
      </main>
    </div>
  );
}
