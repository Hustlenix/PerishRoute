import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Flame,
  Plus,
  RotateCcw,
  Snowflake,
  Truck,
  X,
} from 'lucide-react';
import {
  computeDecayRatePerMin,
  computeRemainingEdibleMinutes,
  FOOD_CATEGORY_META,
  getDonorHoldingTempC,
} from '../engine/perishDecay';
import { CRISIS_SCENARIOS } from '../engine/seedNetwork';
import type {
  FoodCategory,
  RecipientShelter,
  RescueVehicle,
  SolverStrategy,
  StrategyComparison,
  SurplusDrop,
} from '../engine/types';
import { RouteThreeViewport } from '../three/RouteThreeViewport';
import type { InspectorBinKind } from '../three/inspectorModels';
import { WasteInspectorCanvas } from '../three/WasteInspectorCanvas';

interface DispatchMapViewProps {
  scenarioId: string;
  strategy: SolverStrategy;
  clockMin: number;
  drops: SurplusDrop[];
  vehicles: RescueVehicle[];
  shelters: RecipientShelter[];
  comparison: StrategyComparison;
  onSelectScenario: (id: string) => void;
  onChangeStrategy: (strategy: SolverStrategy) => void;
  onAdvanceClock: (deltaMin: number) => void;
  onResetClock: () => void;
  onInjectUrgentDrop: (drop: SurplusDrop) => void;
  onCommitDispatchBatch: () => Promise<void>;
}

const SCENARIO_SHORT_LABELS: Record<string, string> = {
  'evening-rush': 'Rush Hour',
  'heatwave-failure': '35°C Heatwave',
  'campus-surge': 'Campus Surge',
};

export function DispatchMapView({
  scenarioId,
  strategy,
  clockMin,
  drops,
  vehicles,
  shelters,
  comparison,
  onSelectScenario,
  onChangeStrategy,
  onAdvanceClock,
  onResetClock,
  onInjectUrgentDrop,
  onCommitDispatchBatch,
}: DispatchMapViewProps) {
  const [selectedVehicleId, setSelectedVehicleId] = useState<string | 'all'>('all');
  const [selectedNode, setSelectedNode] = useState<{
    kind: 'drop' | 'shelter' | 'vehicle';
    id: string;
  } | null>(null);
  const [commitMessage, setCommitMessage] = useState<string | null>(null);
  const [showUrgentModal, setShowUrgentModal] = useState(false);
  const [showRoutesDrawer, setShowRoutesDrawer] = useState(false);

  const [inspectorDropId, setInspectorDropId] = useState<string | null>(null);
  const [inspectorBinKind, setInspectorBinKind] = useState<InspectorBinKind>('cryo_cold');
  const [inspectorSortedInBin, setInspectorSortedInBin] = useState<boolean>(false);
  const [inspectorDelayOffsetMin, setInspectorDelayOffsetMin] = useState<number>(0);

  const [urgentDonor, setUrgentDonor] = useState('Mercy Hospital Cafeteria');
  const [urgentCategory, setUrgentCategory] = useState<FoodCategory>('dairy_cold');
  const [urgentMass, setUrgentMass] = useState('58');
  const [urgentFormError, setUrgentFormError] = useState<string | null>(null);

  const { activePlan, extraKgSaved, extraMealsSaved } = comparison;

  const activeScenario =
    CRISIS_SCENARIOS.find((s) => s.id === scenarioId) ?? CRISIS_SCENARIOS[0];

  const displayedRoutes = useMemo(() => {
    if (selectedVehicleId === 'all') return activePlan.routes;
    return activePlan.routes.filter((r) => r.vehicleId === selectedVehicleId);
  }, [activePlan.routes, selectedVehicleId]);

  const spoiledDropIds = useMemo(() => {
    const set = new Set<string>();
    for (const r of activePlan.routes) {
      for (const s of r.stops) {
        if (s.kind === 'dropoff' && s.spoiledOnArrival) set.add(s.dropId);
      }
    }
    for (const rej of activePlan.rejectedDrops) {
      set.add(rej.dropId);
    }
    return set;
  }, [activePlan]);

  const inspectorDrop = useMemo(() => {
    if (selectedNode?.kind === 'drop') {
      const clicked = drops.find((d) => d.id === selectedNode.id);
      if (clicked) return clicked;
    }
    if (inspectorDropId) {
      const explicit = drops.find((d) => d.id === inspectorDropId);
      if (explicit) return explicit;
    }
    const firstSpoiled = drops.find((d) => spoiledDropIds.has(d.id));
    return firstSpoiled ?? drops[0] ?? null;
  }, [drops, inspectorDropId, selectedNode, spoiledDropIds]);

  const recommendedBinForDrop = (drop: SurplusDrop | null, spoiled: boolean): InspectorBinKind => {
    if (!drop || spoiled) return 'landfill_waste';
    const req = FOOD_CATEGORY_META[drop.category].requiredStorage;
    if (req === 'refrigerated') return 'cryo_cold';
    if (req === 'insulated_hot') return 'hot_hold';
    return 'pantry_dry';
  };

  const handleSelectInspectorDrop = (drop: SurplusDrop) => {
    setInspectorDropId(drop.id);
    setSelectedNode({ kind: 'drop', id: drop.id });
    setInspectorBinKind(recommendedBinForDrop(drop, spoiledDropIds.has(drop.id)));
    setInspectorSortedInBin(false);
    setInspectorDelayOffsetMin(0);
  };

  const inspectorIsRouteSpoiled = inspectorDrop ? spoiledDropIds.has(inspectorDrop.id) : false;
  const inspectorEffectiveClock = clockMin + inspectorDelayOffsetMin;
  const inspectorRemMin = inspectorDrop
    ? Math.round(computeRemainingEdibleMinutes(inspectorDrop, inspectorEffectiveClock))
    : 0;
  const rawFreshnessPct = inspectorDrop
    ? Math.max(
        5,
        Math.round(
          inspectorDrop.initialFreshnessPct -
            inspectorEffectiveClock *
              computeDecayRatePerMin(
                inspectorDrop.category,
                getDonorHoldingTempC(inspectorDrop)
              )
        )
      )
    : 75;
  const inspectorLooksSpoiled = inspectorIsRouteSpoiled || inspectorRemMin <= 0;
  const inspectorFreshnessPct = inspectorIsRouteSpoiled
    ? Math.min(28, rawFreshnessPct)
    : rawFreshnessPct;

  const inspectorBinCompatibility = useMemo(() => {
    if (!inspectorDrop) return { ok: true, label: 'Ready to sort' };
    if (inspectorLooksSpoiled) {
      return inspectorBinKind === 'landfill_waste'
        ? { ok: true, label: 'Correct waste stream — keeps spoiled batch out of meals' }
        : { ok: false, label: 'Spoiled batch — must be diverted to Waste Stream' };
    }
    const req = FOOD_CATEGORY_META[inspectorDrop.category].requiredStorage;
    if (inspectorBinKind === 'landfill_waste') {
      return { ok: false, label: 'Still edible — do not landfill! Route to cold or pantry bin' };
    }
    if (req === 'refrigerated' && inspectorBinKind !== 'cryo_cold') {
      return { ok: false, label: 'Cold-chain mismatch — needs Cryo 4°C Bin to prevent spoilage' };
    }
    if (req === 'insulated_hot' && inspectorBinKind !== 'hot_hold') {
      return { ok: false, label: 'Thermal mismatch — needs Hot-Hold 63°C Tote' };
    }
    return {
      ok: true,
      label: `Optimal match · saves ${inspectorDrop.massKg} kg (${Math.round(inspectorDrop.massKg * FOOD_CATEGORY_META[inspectorDrop.category].servingsPerKg)} meals)`,
    };
  }, [inspectorBinKind, inspectorDrop, inspectorLooksSpoiled]);

  const inspectedDrop =
    selectedNode?.kind === 'drop' ? drops.find((d) => d.id === selectedNode.id) : null;
  const inspectedShelter =
    selectedNode?.kind === 'shelter' ? shelters.find((s) => s.id === selectedNode.id) : null;
  const inspectedVehicle =
    selectedNode?.kind === 'vehicle' ? vehicles.find((v) => v.id === selectedNode.id) : null;

  const handleCommit = async () => {
    await onCommitDispatchBatch();
    setCommitMessage(
      `Saved ${activePlan.totalRescuedKg} kg (${activePlan.totalMealsRescued.toLocaleString()} meals) to Impact.`
    );
    setTimeout(() => setCommitMessage(null), 4000);
  };

  const handleUrgentSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const mass = Number(urgentMass);
    if (!urgentDonor.trim() || !Number.isFinite(mass) || mass <= 0 || mass > 220) {
      setUrgentFormError('Enter a location name and food weight between 1 and 220 kg.');
      return;
    }
    setUrgentFormError(null);
    const newDrop: SurplusDrop = {
      id: `urg-${Date.now()}`,
      donorName: urgentDonor.trim(),
      neighborhood: 'Central Corridor',
      coords: {
        x: Number((3.5 + ((drops.length * 2.7) % 10)).toFixed(1)),
        y: Number((2.5 + ((drops.length * 1.9) % 6.5)).toFixed(1)),
      },
      category: urgentCategory,
      itemSummary: `Urgent ${FOOD_CATEGORY_META[urgentCategory].shortLabel}`,
      massKg: Math.round(mass),
      initialFreshnessPct: 62,
      ambientTempC: activeScenario.ambientTempC,
      coldStorageOnSite: false,
      pickupWindowEndMin: clockMin + 52,
    };
    onInjectUrgentDrop(newDrop);
    setSelectedNode({ kind: 'drop', id: newDrop.id });
    setShowUrgentModal(false);
  };

  const isNaive = strategy === 'naive_distance';

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-4 sm:px-6 lg:px-8 space-y-3.5">
      {/* Unified Action & Scoreboard Bar: Self-explanatory at 1st glance */}
      <section
        aria-label="Live rescue controls and score"
        className="flex flex-wrap items-center justify-between gap-3 rounded-[4px] border border-[#DCDCD4] bg-[#FFFFFF] px-4 py-3"
      >
        {/* Left: 1-Tap Scenarios + Smart vs Standard GPS Battle Switch */}
        <div className="flex flex-wrap items-center gap-2.5">
          <div role="group" aria-label="City scenario" className="inline-flex rounded-[3px] bg-[#F4F4F0] p-0.5 text-xs">
            {CRISIS_SCENARIOS.map((sc) => {
              const active = sc.id === scenarioId;
              return (
                <button
                  key={sc.id}
                  type="button"
                  onClick={() => {
                    setSelectedNode(null);
                    setSelectedVehicleId('all');
                    setInspectorDropId(null);
                    setInspectorSortedInBin(false);
                    setInspectorDelayOffsetMin(0);
                    onSelectScenario(sc.id);
                  }}
                  aria-pressed={active}
                  className={`inline-flex items-center gap-1 rounded-[2px] px-2.5 py-1.5 font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[#FFFFFF] text-[#141615] font-semibold'
                      : 'text-[#5C605D] hover:text-[#141615]'
                  }`}
                >
                  {sc.id === 'heatwave-failure' && (
                    <Flame className="h-3 w-3 text-[#D97706]" aria-hidden="true" />
                  )}
                  <span>{SCENARIO_SHORT_LABELS[sc.id] ?? sc.name}</span>
                </button>
              );
            })}
          </div>

          <div
            role="group"
            aria-label="Routing mode comparison"
            className="inline-flex rounded-[3px] border border-[#DCDCD4] bg-[#F4F4F0] p-0.5 text-xs"
          >
            <button
              type="button"
              onClick={() => onChangeStrategy('decay_aware')}
              aria-pressed={!isNaive}
              className={`rounded-[2px] px-3 py-1.5 font-semibold transition-colors whitespace-nowrap ${
                !isNaive
                  ? 'bg-[#14532D] text-[#FFFFFF]'
                  : 'text-[#5C605D] hover:text-[#141615]'
              }`}
            >
              Smart Route
            </button>
            <button
              type="button"
              onClick={() => onChangeStrategy('naive_distance')}
              aria-pressed={isNaive}
              className={`rounded-[2px] px-3 py-1.5 font-semibold transition-colors whitespace-nowrap ${
                isNaive
                  ? 'bg-[#B91C1C] text-[#FFFFFF]'
                  : 'text-[#5C605D] hover:text-[#141615]'
              }`}
            >
              Standard GPS
            </button>
          </div>
        </div>

        {/* Center/Right: Big Self-Explanatory Scoreboard + Instant Actions */}
        <div className="flex flex-wrap items-center gap-5">
          <div className="flex items-center gap-5 font-mono tabular-nums">
            <div>
              <p className="text-lg sm:text-xl font-bold leading-none text-[#141615]">
                {activePlan.totalMealsRescued.toLocaleString()}
              </p>
              <p className="mt-0.5 font-sans text-[11px] text-[#5C605D]">Meals saved</p>
            </div>

            <div className="h-7 w-px bg-[#E4E4DC]" aria-hidden="true" />

            <div>
              <p
                className={`text-lg sm:text-xl font-bold leading-none ${
                  activePlan.totalSpoiledKg > 0 ? 'text-[#B91C1C]' : 'text-[#14532D]'
                }`}
              >
                {activePlan.totalSpoiledKg > 0
                  ? `${activePlan.totalSpoiledKg} kg lost`
                  : `${activePlan.totalRescuedKg} kg saved`}
              </p>
              <p className="mt-0.5 font-sans text-[11px] text-[#5C605D]">
                {isNaive
                  ? `${extraKgSaved} kg more could be saved`
                  : `+${extraMealsSaved} meals vs GPS`}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-1.5 rounded-[3px] border border-[#DCDCD4] bg-[#F7F7F3] px-2 py-1 text-xs">
              <Clock className="h-3.5 w-3.5 text-[#5C605D]" aria-hidden="true" />
              <span className="font-mono font-semibold text-[#141615] tabular-nums">
                +{clockMin}m
              </span>
              <button
                type="button"
                onClick={() => onAdvanceClock(15)}
                className="rounded-[2px] border border-[#DCDCD4] bg-[#FFFFFF] px-1.5 py-0.5 text-[11px] font-semibold text-[#141615] hover:bg-[#ECECE6] whitespace-nowrap"
              >
                +15m
              </button>
              {clockMin > 0 && (
                <button
                  type="button"
                  onClick={onResetClock}
                  aria-label="Reset clock"
                  className="p-0.5 text-[#5C605D] hover:text-[#141615]"
                >
                  <RotateCcw className="h-3 w-3" aria-hidden="true" />
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => setShowUrgentModal((v) => !v)}
              className="inline-flex items-center gap-1 rounded-[3px] border border-[#DCDCD4] bg-[#FFFFFF] px-3 py-1.5 text-xs font-semibold text-[#141615] hover:bg-[#F4F4F0] whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Drop Food</span>
            </button>

            <button
              type="button"
              onClick={handleCommit}
              className="inline-flex items-center gap-1.5 rounded-[3px] bg-[#14532D] px-3.5 py-1.5 text-xs font-semibold text-[#FFFFFF] hover:bg-[#104224] whitespace-nowrap"
            >
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Save Run</span>
            </button>
          </div>
        </div>
      </section>

      {commitMessage && (
        <p
          role="status"
          className="rounded-[3px] border border-[#B6D7BE] bg-[#ECF5EE] px-3.5 py-2 text-xs font-medium text-[#14532D]"
        >
          {commitMessage}
        </p>
      )}

      {/* Inline Drop Food Bar */}
      {showUrgentModal && (
        <form
          onSubmit={handleUrgentSubmit}
          className="rounded-[4px] border border-[#B45309]/40 bg-[#FEF9EE] p-4 space-y-3"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-bold text-[#141615]">
              Drop Live Food Batch Into City
            </h2>
            <span className="font-mono text-[11px] text-[#5C605D]">
              {activeScenario.ambientTempC}°C outside · 52m window
            </span>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <div>
              <label htmlFor="urgent-donor-name" className="block text-[11px] font-medium text-[#5C605D]">
                Pickup Place
              </label>
              <input
                id="urgent-donor-name"
                type="text"
                value={urgentDonor}
                onChange={(e) => setUrgentDonor(e.target.value)}
                className="mt-1 block w-full rounded-[3px] border border-[#DCDCD4] bg-[#FFFFFF] px-2.5 py-1.5 text-xs text-[#141615] focus:border-[#14532D] focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="urgent-food-cat" className="block text-[11px] font-medium text-[#5C605D]">
                Food Type
              </label>
              <select
                id="urgent-food-cat"
                value={urgentCategory}
                onChange={(e) => setUrgentCategory(e.target.value as FoodCategory)}
                className="mt-1 block w-full rounded-[3px] border border-[#DCDCD4] bg-[#FFFFFF] px-2.5 py-1.5 text-xs font-medium text-[#141615] focus:border-[#14532D] focus:outline-none"
              >
                {Object.values(FOOD_CATEGORY_META).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.shortLabel}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="urgent-mass-kg" className="block text-[11px] font-medium text-[#5C605D]">
                Weight (kg)
              </label>
              <input
                id="urgent-mass-kg"
                type="number"
                min={1}
                max={220}
                value={urgentMass}
                onChange={(e) => setUrgentMass(e.target.value)}
                className="mt-1 block w-full rounded-[3px] border border-[#DCDCD4] bg-[#FFFFFF] px-2.5 py-1.5 font-mono text-xs text-[#141615] focus:border-[#14532D] focus:outline-none"
              />
            </div>
            <div className="flex items-end gap-2">
              <button
                type="submit"
                className="rounded-[3px] bg-[#14532D] px-3.5 py-1.5 text-xs font-semibold text-[#FFFFFF] hover:bg-[#104224] whitespace-nowrap"
              >
                Add to 3D City
              </button>
              <button
                type="button"
                onClick={() => setShowUrgentModal(false)}
                className="rounded-[3px] border border-[#DCDCD4] bg-[#FFFFFF] px-3 py-1.5 text-xs font-medium text-[#5C605D] hover:text-[#141615] whitespace-nowrap"
              >
                Cancel
              </button>
            </div>
          </div>
          {urgentFormError && (
            <p role="alert" className="text-xs font-medium text-[#B91C1C]">
              {urgentFormError}
            </p>
          )}
        </form>
      )}

      {/* Fleet filter strip */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSelectedVehicleId('all')}
            aria-pressed={selectedVehicleId === 'all'}
            className={`rounded-[3px] border px-2.5 py-1 text-xs font-medium whitespace-nowrap ${
              selectedVehicleId === 'all'
                ? 'border-[#141615] bg-[#141615] text-[#FFFFFF]'
                : 'border-[#DCDCD4] bg-[#FFFFFF] text-[#5C605D] hover:text-[#141615]'
            }`}
          >
            All Trucks ({vehicles.filter((v) => v.active).length})
          </button>
          {vehicles.map((v) => (
            <button
              key={v.id}
              type="button"
              onClick={() => setSelectedVehicleId(v.id)}
              aria-pressed={selectedVehicleId === v.id}
              className={`inline-flex items-center gap-1.5 rounded-[3px] border px-2.5 py-1 text-xs font-medium whitespace-nowrap ${
                selectedVehicleId === v.id
                  ? 'border-[#141615] bg-[#141615] text-[#FFFFFF]'
                  : 'border-[#DCDCD4] bg-[#FFFFFF] text-[#141615] hover:bg-[#F4F4F0]'
              } ${!v.active ? 'opacity-45' : ''}`}
            >
              <span
                className="h-2 w-2 rounded-[1px]"
                style={{ backgroundColor: v.color }}
                aria-hidden="true"
              />
              <span>{v.callSign}</span>
            </button>
          ))}
        </div>

        <span className="font-mono text-[11px] text-[#5C605D]">
          {activePlan.totalCo2eSavedKg} kg CO2e avoided · {activePlan.totalDistanceKm} km driven
        </span>
      </div>

      {/* Main Hero 3D Stage + Optional Slide-In Route Drawer */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 items-start">
        <section className={showRoutesDrawer ? 'lg:col-span-8 space-y-3' : 'lg:col-span-12 space-y-3'}>
          <RouteThreeViewport
            drops={drops}
            vehicles={vehicles}
            shelters={shelters}
            plan={activePlan}
            ambientTempC={activeScenario.ambientTempC}
            selectedVehicleId={selectedVehicleId}
            selectedNodeId={selectedNode?.id ?? null}
            onSelectNode={(node) => {
              setSelectedNode(node);
              if (node.kind === 'drop') {
                const picked = drops.find((d) => d.id === node.id) ?? null;
                if (picked) {
                  setInspectorDropId(picked.id);
                  setInspectorBinKind(
                    recommendedBinForDrop(picked, spoiledDropIds.has(picked.id))
                  );
                  setInspectorSortedInBin(false);
                }
              }
            }}
            showManifestDrawer={showRoutesDrawer}
            onToggleManifestDrawer={() => setShowRoutesDrawer((d) => !d)}
          />

          {/* Compact Selected Node Inspector */}
          {(inspectedDrop || inspectedShelter || inspectedVehicle) && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-[4px] border border-[#DCDCD4] bg-[#FFFFFF] px-4 py-3">
              {inspectedDrop && (
                <>
                  <div>
                    <p className="text-[11px] font-medium text-[#5C605D]">
                      Pickup · {FOOD_CATEGORY_META[inspectedDrop.category].shortLabel}
                    </p>
                    <p className="font-display text-sm font-bold text-[#141615]">
                      {inspectedDrop.donorName} — {inspectedDrop.itemSummary}
                    </p>
                  </div>
                  <div className="flex items-center gap-4 font-mono text-xs tabular-nums">
                    <span>{inspectedDrop.massKg} kg</span>
                    <span>
                      {Math.round(computeRemainingEdibleMinutes(inspectedDrop, clockMin))}m before spoilage
                    </span>
                  </div>
                </>
              )}

              {inspectedShelter && (
                <>
                  <div>
                    <p className="text-[11px] font-medium text-[#5C605D]">
                      Food Pantry Hub · {inspectedShelter.neighborhood}
                    </p>
                    <p className="font-display text-sm font-bold text-[#141615]">
                      {inspectedShelter.name}
                    </p>
                  </div>
                  <div className="flex items-center gap-4 font-mono text-xs tabular-nums">
                    <span>Capacity {inspectedShelter.capacityKg} kg</span>
                    <span>{inspectedShelter.acceptsCold ? 'Fridge Ready' : 'Dry Storage'}</span>
                  </div>
                </>
              )}

              {inspectedVehicle && (
                <>
                  <div>
                    <p className="text-[11px] font-medium text-[#5C605D]">
                      Truck · Driver {inspectedVehicle.driverName}
                    </p>
                    <p className="font-display text-sm font-bold text-[#141615]">
                      {inspectedVehicle.callSign} ({inspectedVehicle.active ? 'Active' : 'Offline'})
                    </p>
                  </div>
                  <div className="flex items-center gap-4 font-mono text-xs tabular-nums">
                    <span>Max {inspectedVehicle.capacityKg} kg</span>
                    <span>{inspectedVehicle.speedKmh} km/h</span>
                    <span>
                      {inspectedVehicle.refrigerated
                        ? 'Refrigerated'
                        : inspectedVehicle.insulatedHot
                          ? 'Hot-Box'
                          : 'Standard'}
                    </span>
                  </div>
                </>
              )}
            </div>
          )}
        </section>

        {/* On-Demand Route List Drawer (hidden by default so 3D city dominates!) */}
        {showRoutesDrawer && (
          <aside className="lg:col-span-4 rounded-[4px] border border-[#DCDCD4] bg-[#FFFFFF] p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-[#E8E8E2] pb-2.5">
              <h2 className="font-display text-sm font-bold text-[#141615]">
                Truck Stop Order
              </h2>
              <button
                type="button"
                onClick={() => setShowRoutesDrawer(false)}
                aria-label="Close route list"
                className="rounded-[2px] p-1 text-[#5C605D] hover:bg-[#F4F4F0] hover:text-[#141615]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {activePlan.rejectedDrops.length > 0 && (
              <div className="rounded-[3px] border border-[#E9B9AB] bg-[#FDF0EC] p-2.5 space-y-1">
                <div className="flex items-center gap-1.5 text-xs font-bold text-[#9A3412]">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{activePlan.rejectedDrops.length} Missed / Wasted</span>
                </div>
                {activePlan.rejectedDrops.map((r) => (
                  <p key={r.dropId} className="text-[11px] text-[#7C2D12]">
                    {r.donorName} ({r.massKg} kg)
                  </p>
                ))}
              </div>
            )}

            <div className="max-h-[540px] overflow-y-auto divide-y divide-[#E8E8E2] pr-1">
              {displayedRoutes.map((route) => {
                const veh = vehicles.find((v) => v.id === route.vehicleId);
                return (
                  <div key={route.vehicleId} className="py-3 first:pt-0 last:pb-0">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <Truck className="h-3.5 w-3.5" style={{ color: route.color }} aria-hidden="true" />
                        <span className="font-mono text-xs font-bold text-[#141615]">
                          {route.callSign}
                        </span>
                        {veh?.refrigerated && (
                          <Snowflake className="h-3 w-3 text-[#0284C7]" aria-hidden="true" />
                        )}
                      </div>
                      <span className="font-mono text-[11px] text-[#5C605D] tabular-nums">
                        {route.rescuedMassKg} kg · {route.totalDistanceKm} km
                      </span>
                    </div>

                    {route.stops.length === 0 ? (
                      <p className="mt-1 text-[11px] text-[#7D827E]">Parked</p>
                    ) : (
                      <ol className="mt-2 space-y-1">
                        {route.stops.map((stop, idx) => (
                          <li key={stop.id} className="flex items-center justify-between gap-2 text-xs">
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className="flex h-4 w-4 items-center justify-center rounded-[2px] font-mono text-[10px] font-semibold text-white shrink-0"
                                style={{
                                  backgroundColor: stop.spoiledOnArrival ? '#B91C1C' : route.color,
                                }}
                              >
                                {idx + 1}
                              </span>
                              <span className="truncate text-[#141615]">
                                {stop.kind === 'pickup' ? 'Pick ' : 'Drop '}
                                {stop.locationName}
                              </span>
                            </div>
                            <span
                              className={`font-mono text-[11px] tabular-nums shrink-0 ${
                                stop.spoiledOnArrival ? 'font-semibold text-[#B91C1C]' : 'text-[#5C605D]'
                              }`}
                            >
                              {stop.freshnessAtStopPct}%
                            </span>
                          </li>
                        ))}
                      </ol>
                    )}
                  </div>
                );
              })}
            </div>
          </aside>
        )}
      </div>

      {/* Interactive 3D Bin & Waste Item Inspector Showcase */}
      {inspectorDrop && (
        <section
          aria-label="3D bin and waste item inspector"
          className="rounded-[4px] border border-[#DCDCD4] bg-[#FFFFFF] p-4 sm:p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E8E8E2] pb-3">
            <div>
              <h2 className="font-display text-base font-bold text-[#141615]">
                3D Bin &amp; Food Item Inspector
              </h2>
              <p className="text-xs text-[#5C605D]">
                Click any food drop or inspect how bin storage stops spoilage in real time.
              </p>
            </div>

            {/* Live Food Drop Selector */}
            <div className="flex flex-wrap items-center gap-1.5">
              {drops.slice(0, 6).map((drop) => {
                const isCurrent = drop.id === inspectorDrop.id;
                const wasted = spoiledDropIds.has(drop.id);
                return (
                  <button
                    key={drop.id}
                    type="button"
                    onClick={() => handleSelectInspectorDrop(drop)}
                    aria-pressed={isCurrent}
                    className={`rounded-[3px] border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                      isCurrent
                        ? wasted
                          ? 'border-[#B91C1C] bg-[#B91C1C] text-[#FFFFFF]'
                          : 'border-[#14532D] bg-[#14532D] text-[#FFFFFF]'
                        : wasted
                          ? 'border-[#FCA5A5] bg-[#FEF2F2] text-[#B91C1C] hover:bg-[#FEE2E2]'
                          : 'border-[#DCDCD4] bg-[#F7F7F3] text-[#141615] hover:bg-[#ECECE6]'
                    }`}
                  >
                    {drop.donorName.split(' ')[0]} · {drop.massKg}kg{wasted ? ' (Wasted)' : ''}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 items-stretch">
            <div className="lg:col-span-8">
              <WasteInspectorCanvas
                binKind={inspectorBinKind}
                category={inspectorDrop.category}
                donorName={inspectorDrop.donorName}
                itemSummary={inspectorDrop.itemSummary}
                freshnessPct={inspectorFreshnessPct}
                isSpoiled={inspectorLooksSpoiled}
                isSortedInside={inspectorSortedInBin}
                onToggleSortedInside={() => setInspectorSortedInBin((s) => !s)}
              />
            </div>

            <div className="lg:col-span-4 flex flex-col justify-between gap-4">
              <div className="space-y-4">
                <div>
                  <p className="text-xs text-[#5C605D]">
                    {FOOD_CATEGORY_META[inspectorDrop.category].label} · {inspectorDrop.neighborhood}
                  </p>
                  <h3 className="mt-0.5 font-display text-lg font-bold text-[#141615]">
                    {inspectorDrop.donorName}
                  </h3>
                  <p className="mt-1 text-sm text-[#3F4440]">{inspectorDrop.itemSummary}</p>
                </div>

                <div className="grid grid-cols-3 gap-3 border-y border-[#E8E8E2] py-3 font-mono tabular-nums">
                  <div>
                    <p className="text-base font-bold text-[#141615]">{inspectorDrop.massKg} kg</p>
                    <p className="font-sans text-[11px] text-[#5C605D]">Weight</p>
                  </div>
                  <div>
                    <p
                      className={`text-base font-bold ${
                        inspectorLooksSpoiled ? 'text-[#B91C1C]' : 'text-[#14532D]'
                      }`}
                    >
                      {inspectorFreshnessPct}%
                    </p>
                    <p className="font-sans text-[11px] text-[#5C605D]">Freshness</p>
                  </div>
                  <div>
                    <p className="text-base font-bold text-[#141615]">
                      {inspectorLooksSpoiled ? '0m' : `${inspectorRemMin}m`}
                    </p>
                    <p className="font-sans text-[11px] text-[#5C605D]">Edible window</p>
                  </div>
                </div>

                {/* Target Bin Selector */}
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold text-[#141615]">
                    Sort into 3D Bin Compartment
                  </p>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(
                      [
                        { id: 'cryo_cold', label: 'Cryo 4°C Bin' },
                        { id: 'hot_hold', label: 'Hot-Hold 63°C' },
                        { id: 'pantry_dry', label: 'Dry Pantry Bin' },
                        { id: 'landfill_waste', label: 'Waste Stream' },
                      ] as const
                    ).map((binOpt) => {
                      const active = inspectorBinKind === binOpt.id;
                      return (
                        <button
                          key={binOpt.id}
                          type="button"
                          onClick={() => {
                            setInspectorBinKind(binOpt.id);
                            setInspectorSortedInBin(true);
                          }}
                          aria-pressed={active}
                          className={`rounded-[3px] border px-2.5 py-2 text-xs font-medium text-left transition-colors whitespace-nowrap ${
                            active
                              ? binOpt.id === 'landfill_waste'
                                ? 'border-[#B91C1C] bg-[#B91C1C] text-[#FFFFFF]'
                                : 'border-[#14532D] bg-[#14532D] text-[#FFFFFF]'
                              : 'border-[#DCDCD4] bg-[#F7F7F3] text-[#141615] hover:bg-[#ECECE6]'
                          }`}
                        >
                          {binOpt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Interactive Delay Preview Slider */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <label htmlFor="inspector-delay-slider" className="font-semibold text-[#141615]">
                      Preview Spoilage Delay
                    </label>
                    <span className="font-mono tabular-nums text-[#5C605D]">
                      +{inspectorDelayOffsetMin} min
                    </span>
                  </div>
                  <input
                    id="inspector-delay-slider"
                    type="range"
                    min={0}
                    max={90}
                    step={5}
                    value={inspectorDelayOffsetMin}
                    onChange={(e) => setInspectorDelayOffsetMin(Number(e.target.value))}
                    className="w-full accent-[#14532D] cursor-pointer"
                  />
                </div>
              </div>

              <div
                className={`rounded-[3px] border px-3 py-2.5 text-xs font-medium ${
                  inspectorBinCompatibility.ok
                    ? 'border-[#B6D7BE] bg-[#ECF5EE] text-[#14532D]'
                    : 'border-[#FCA5A5] bg-[#FEF2F2] text-[#B91C1C]'
                }`}
              >
                {inspectorBinCompatibility.label}
              </div>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
