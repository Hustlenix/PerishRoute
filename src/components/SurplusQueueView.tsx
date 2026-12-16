import { useMemo, useState } from 'react';
import {
  Line,
  LineChart,
  CartesianGrid,
  Legend,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Plus, Search, Trash2 } from 'lucide-react';
import {
  buildDecayCurvePoints,
  computeRemainingEdibleMinutes,
  EDIBLE_FRESHNESS_CUTOFF_PCT,
  FOOD_CATEGORY_META,
} from '../engine/perishDecay';
import { BASE_VEHICLES } from '../engine/seedNetwork';
import type { DispatchPlan, FoodCategory, SurplusDrop } from '../engine/types';

interface SurplusQueueViewProps {
  drops: SurplusDrop[];
  clockMin: number;
  defaultAmbientTempC: number;
  plan: DispatchPlan;
  onAddDrop: (drop: SurplusDrop) => void;
  onDeleteDrop: (id: string) => void;
}

export function SurplusQueueView({
  drops,
  clockMin,
  defaultAmbientTempC,
  plan,
  onAddDrop,
  onDeleteDrop,
}: SurplusQueueViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | FoodCategory>('all');

  const [donorName, setDonorName] = useState('');
  const [itemSummary, setItemSummary] = useState('');
  const [category, setCategory] = useState<FoodCategory>('dairy_cold');
  const [massKg, setMassKg] = useState('45');
  const [freshnessPct, setFreshnessPct] = useState('72');
  const [ambientTempC, setAmbientTempC] = useState(String(defaultAmbientTempC));
  const [windowMin, setWindowMin] = useState('65');
  const [coldOnSite, setColdOnSite] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const assignmentByDrop = useMemo(() => {
    const map = new Map<string, { vehicle: string; arrivalFreshness: number; spoiled: boolean }>();
    for (const r of plan.routes) {
      for (const s of r.stops) {
        if (s.kind === 'dropoff') {
          map.set(s.dropId, {
            vehicle: r.callSign,
            arrivalFreshness: s.freshnessAtStopPct,
            spoiled: s.spoiledOnArrival,
          });
        }
      }
    }
    return map;
  }, [plan]);

  const filteredDrops = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return drops
      .filter((d) => {
        if (categoryFilter !== 'all' && d.category !== categoryFilter) return false;
        if (
          q &&
          !d.donorName.toLowerCase().includes(q) &&
          !d.itemSummary.toLowerCase().includes(q) &&
          !d.neighborhood.toLowerCase().includes(q)
        ) {
          return false;
        }
        return true;
      })
      .sort(
        (a, b) =>
          computeRemainingEdibleMinutes(a, clockMin) -
          computeRemainingEdibleMinutes(b, clockMin)
      );
  }, [drops, categoryFilter, searchQuery, clockMin]);

  const previewDrop: SurplusDrop = useMemo(
    () => ({
      id: 'preview',
      donorName: donorName || 'Preview Batch',
      neighborhood: 'Central',
      coords: { x: 8, y: 5 },
      category,
      itemSummary: itemSummary || FOOD_CATEGORY_META[category].label,
      massKg: Number(massKg) || 40,
      initialFreshnessPct: Math.min(100, Math.max(40, Number(freshnessPct) || 72)),
      ambientTempC: Number(ambientTempC) || defaultAmbientTempC,
      coldStorageOnSite: coldOnSite,
      pickupWindowEndMin: Number(windowMin) || 65,
    }),
    [donorName, itemSummary, category, massKg, freshnessPct, ambientTempC, coldOnSite, windowMin, defaultAmbientTempC]
  );

  const decayCurve = useMemo(() => {
    const ambientVeh = BASE_VEHICLES.find((v) => !v.refrigerated && !v.insulatedHot)!;
    const chilledVeh =
      category === 'hot_prepared'
        ? BASE_VEHICLES.find((v) => v.insulatedHot)!
        : BASE_VEHICLES.find((v) => v.refrigerated)!;
    return buildDecayCurvePoints(previewDrop, ambientVeh, chilledVeh, 150);
  }, [previewDrop, category]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const mass = Number(massKg);
    const fresh = Number(freshnessPct);
    const temp = Number(ambientTempC);
    const win = Number(windowMin);

    if (!donorName.trim()) {
      setFormError('Enter a donor facility or market name.');
      return;
    }
    if (!Number.isFinite(mass) || mass < 1 || mass > 300) {
      setFormError('Enter a batch mass between 1 and 300 kg.');
      return;
    }
    if (!Number.isFinite(fresh) || fresh < 40 || fresh > 100) {
      setFormError('Initial freshness must be between 40% and 100%.');
      return;
    }

    setFormError(null);
    onAddDrop({
      id: `drop-${Date.now()}`,
      donorName: donorName.trim(),
      neighborhood: 'Added Batch',
      coords: {
        x: Number((2.5 + ((drops.length * 3.1) % 11)).toFixed(1)),
        y: Number((2.2 + ((drops.length * 2.3) % 7)).toFixed(1)),
      },
      category,
      itemSummary: itemSummary.trim() || FOOD_CATEGORY_META[category].label,
      massKg: Math.round(mass),
      initialFreshnessPct: Math.round(fresh),
      ambientTempC: Number.isFinite(temp) ? temp : defaultAmbientTempC,
      coldStorageOnSite: coldOnSite,
      pickupWindowEndMin: clockMin + (Number.isFinite(win) && win > 10 ? Math.round(win) : 65),
    });

    setDonorName('');
    setItemSummary('');
  };

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8 space-y-6">
      <div className="border-b border-[#DCDCD4] pb-3">
        <h1 className="font-display text-2xl font-bold tracking-tight text-[#141615]">
          Live Food Drops
        </h1>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
        {/* Left: Add Batch Form + Live Decay Preview */}
        <section className="lg:col-span-5 space-y-5">
          <form
            onSubmit={handleSubmit}
            className="rounded-[4px] border border-[#DCDCD4] bg-[#FFFFFF] p-5 space-y-3.5"
          >
            <h2 className="text-xs font-bold uppercase tracking-wider text-[#141615]">
              Add Surplus Food
            </h2>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="queue-donor" className="block text-[11px] font-medium text-[#5C605D]">
                  Donor Facility
                </label>
                <input
                  id="queue-donor"
                  type="text"
                  placeholder="e.g. Oakridge Grocers"
                  value={donorName}
                  onChange={(e) => setDonorName(e.target.value)}
                  className="mt-1 block w-full rounded-[3px] border border-[#DCDCD4] bg-[#FFFFFF] px-2.5 py-1.5 text-xs text-[#141615] focus:border-[#14532D] focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="queue-summary" className="block text-[11px] font-medium text-[#5C605D]">
                  Food Items
                </label>
                <input
                  id="queue-summary"
                  type="text"
                  placeholder="e.g. Packaged Yogurt & Cheese"
                  value={itemSummary}
                  onChange={(e) => setItemSummary(e.target.value)}
                  className="mt-1 block w-full rounded-[3px] border border-[#DCDCD4] bg-[#FFFFFF] px-2.5 py-1.5 text-xs text-[#141615] focus:border-[#14532D] focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="queue-cat" className="block text-[11px] font-medium text-[#5C605D]">
                  Thermal Category
                </label>
                <select
                  id="queue-cat"
                  value={category}
                  onChange={(e) => setCategory(e.target.value as FoodCategory)}
                  className="mt-1 block w-full rounded-[3px] border border-[#DCDCD4] bg-[#FFFFFF] px-2.5 py-1.5 text-xs font-medium text-[#141615] focus:border-[#14532D] focus:outline-none"
                >
                  {Object.values(FOOD_CATEGORY_META).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="queue-mass" className="block text-[11px] font-medium text-[#5C605D]">
                  Mass (kg)
                </label>
                <input
                  id="queue-mass"
                  type="number"
                  min={1}
                  max={300}
                  value={massKg}
                  onChange={(e) => setMassKg(e.target.value)}
                  className="mt-1 block w-full rounded-[3px] border border-[#DCDCD4] bg-[#FFFFFF] px-2.5 py-1.5 font-mono text-xs text-[#141615] focus:border-[#14532D] focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label htmlFor="queue-fresh" className="block text-[11px] font-medium text-[#5C605D]">
                  Freshness (%)
                </label>
                <input
                  id="queue-fresh"
                  type="number"
                  min={40}
                  max={100}
                  value={freshnessPct}
                  onChange={(e) => setFreshnessPct(e.target.value)}
                  className="mt-1 block w-full rounded-[3px] border border-[#DCDCD4] bg-[#FFFFFF] px-2.5 py-1.5 font-mono text-xs text-[#141615] focus:border-[#14532D] focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="queue-temp" className="block text-[11px] font-medium text-[#5C605D]">
                  Dock Temp (°C)
                </label>
                <input
                  id="queue-temp"
                  type="number"
                  min={0}
                  max={45}
                  value={ambientTempC}
                  onChange={(e) => setAmbientTempC(e.target.value)}
                  className="mt-1 block w-full rounded-[3px] border border-[#DCDCD4] bg-[#FFFFFF] px-2.5 py-1.5 font-mono text-xs text-[#141615] focus:border-[#14532D] focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="queue-window" className="block text-[11px] font-medium text-[#5C605D]">
                  Window (min)
                </label>
                <input
                  id="queue-window"
                  type="number"
                  min={15}
                  max={240}
                  value={windowMin}
                  onChange={(e) => setWindowMin(e.target.value)}
                  className="mt-1 block w-full rounded-[3px] border border-[#DCDCD4] bg-[#FFFFFF] px-2.5 py-1.5 font-mono text-xs text-[#141615] focus:border-[#14532D] focus:outline-none"
                />
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs text-[#141615]">
              <input
                type="checkbox"
                checked={coldOnSite}
                onChange={(e) => setColdOnSite(e.target.checked)}
                className="h-4 w-4 rounded-[2px] accent-[#14532D]"
              />
              <span>Held in chilled/insulated staging at donor dock</span>
            </label>

            {formError && (
              <p role="alert" className="text-xs font-medium text-[#B91C1C]">
                {formError}
              </p>
            )}

            <button
              type="submit"
              className="inline-flex w-full items-center justify-center gap-2 rounded-[3px] bg-[#14532D] px-4 py-2 text-xs font-semibold text-[#FFFFFF] hover:bg-[#104224]"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Add to 3D City</span>
            </button>
          </form>

          {/* Live Spoilage Curve */}
          <div className="rounded-[4px] border border-[#DCDCD4] bg-[#FFFFFF] p-4">
            <div className="mb-3 flex items-center justify-between border-b border-[#E8E8E2] pb-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#141615]">
                Spoilage Speed
              </h3>
              <span className="font-mono text-[11px] text-[#5C605D]">
                Spoils below {EDIBLE_FRESHNESS_CUTOFF_PCT}%
              </span>
            </div>
            <div className="h-48 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={decayCurve} margin={{ top: 6, right: 12, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E8E8E2" vertical={false} />
                  <XAxis dataKey="minute" tick={{ fontSize: 11, fill: '#5C605D' }} unit="m" />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#5C605D' }} unit="%" />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#FFFFFF',
                      borderColor: '#DCDCD4',
                      borderRadius: '3px',
                      fontSize: '11px',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                  <ReferenceLine y={EDIBLE_FRESHNESS_CUTOFF_PCT} stroke="#B91C1C" strokeDasharray="4 4" />
                  <Line
                    type="monotone"
                    dataKey="refrigeratedPct"
                    name="Cold/Hot Hold"
                    stroke="#14532D"
                    strokeWidth={2}
                    dot={false}
                    isAnimationActive={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="unchilledPct"
                    name="Unchilled Dock"
                    stroke="#B45309"
                    strokeWidth={2}
                    dot={false}
                    isAnimationActive={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
        </section>

        {/* Right: Active Surplus Table */}
        <section className="lg:col-span-7 rounded-[4px] border border-[#DCDCD4] bg-[#FFFFFF] overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCDCD4] px-4 py-3">
            <h2 className="font-display text-sm font-bold text-[#141615]">
              Active Surplus Batches ({filteredDrops.length})
            </h2>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#5C605D]"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  aria-label="Search surplus queue"
                  placeholder="Search donor or item..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="rounded-[3px] border border-[#DCDCD4] bg-[#FFFFFF] py-1.5 pl-8 pr-3 text-xs text-[#141615] focus:border-[#14532D] focus:outline-none"
                />
              </div>

              <select
                aria-label="Filter by food category"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value as 'all' | FoodCategory)}
                className="rounded-[3px] border border-[#DCDCD4] bg-[#FFFFFF] px-2.5 py-1.5 text-xs font-medium text-[#141615] focus:border-[#14532D] focus:outline-none"
              >
                <option value="all">All Categories</option>
                {Object.values(FOOD_CATEGORY_META).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.shortLabel}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#DCDCD4] bg-[#F4F4F0] text-[11px] uppercase tracking-wider text-[#5C605D]">
                  <th className="px-4 py-2.5 font-semibold">Donor & Items</th>
                  <th className="px-4 py-2.5 font-semibold">Category</th>
                  <th className="px-4 py-2.5 font-semibold text-right">Mass</th>
                  <th className="px-4 py-2.5 font-semibold text-right">Edible Rem.</th>
                  <th className="px-4 py-2.5 font-semibold">Route Status</th>
                  <th className="px-4 py-2.5 font-semibold text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E8E8E2]">
                {filteredDrops.map((d) => {
                  const rem = Math.round(computeRemainingEdibleMinutes(d, clockMin));
                  const assign = assignmentByDrop.get(d.id);
                  return (
                    <tr key={d.id} className="hover:bg-[#F7F7F3]">
                      <td className="px-4 py-3">
                        <p className="font-semibold text-[#141615]">{d.donorName}</p>
                        <p className="text-[11px] text-[#5C605D]">
                          {d.itemSummary} · {d.coldStorageOnSite ? 'Chilled hold' : `${d.ambientTempC}°C dock`}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-[#5C605D] whitespace-nowrap">
                        {FOOD_CATEGORY_META[d.category].shortLabel}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-medium text-[#141615] whitespace-nowrap">
                        {d.massKg} kg
                      </td>
                      <td
                        className={`px-4 py-3 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                          rem <= 0
                            ? 'text-[#B91C1C]'
                            : rem < 55
                              ? 'text-[#B45309]'
                              : 'text-[#14532D]'
                        }`}
                      >
                        {rem}m
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {assign ? (
                          <span
                            className={`font-mono text-[11px] font-semibold ${
                              assign.spoiled ? 'text-[#B91C1C]' : 'text-[#14532D]'
                            }`}
                          >
                            {assign.vehicle} ({assign.arrivalFreshness}%)
                          </span>
                        ) : (
                          <span className="font-mono text-[11px] text-[#B91C1C]">Unassigned</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => onDeleteDrop(d.id)}
                          aria-label={`Remove ${d.donorName}`}
                          className="rounded-[2px] p-1.5 text-[#5C605D] hover:bg-[#FDF0EC] hover:text-[#B91C1C]"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}
