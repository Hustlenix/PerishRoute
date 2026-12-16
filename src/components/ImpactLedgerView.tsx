import { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { RefreshCw, Search, Trash2 } from 'lucide-react';
import type { RescueAuditRecord, SolverStrategy } from '../engine/types';

interface ImpactLedgerViewProps {
  records: RescueAuditRecord[];
  onClearLedger: () => void;
  onRestoreSeedLedger: () => void;
  onGoToDispatch: () => void;
}

export function ImpactLedgerView({
  records,
  onClearLedger,
  onRestoreSeedLedger,
  onGoToDispatch,
}: ImpactLedgerViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [strategyFilter, setStrategyFilter] = useState<'all' | SolverStrategy>('all');

  const summary = useMemo(() => {
    const totalRescuedKg = records.reduce((s, r) => s + r.rescuedKg, 0);
    const totalMeals = records.reduce((s, r) => s + r.mealsRescued, 0);
    const totalCo2eKg = records.reduce((s, r) => s + r.co2eSavedKg, 0);
    const totalExtraSaved = records.reduce((s, r) => s + r.extraKgVsBaseline, 0);
    const avgCompliance =
      records.length > 0
        ? Math.round(records.reduce((s, r) => s + r.coldChainCompliancePct, 0) / records.length)
        : 0;

    return {
      totalRescuedKg: Math.round(totalRescuedKg),
      totalMeals,
      totalCo2eKg: Number(totalCo2eKg.toFixed(1)),
      totalExtraSaved: Math.round(totalExtraSaved),
      avgCompliance,
    };
  }, [records]);

  const chartSeries = useMemo(() => {
    return [...records]
      .sort((a, b) => a.timestamp - b.timestamp)
      .map((r, idx) => ({
        run: `Run #${idx + 1}`,
        Rescued: r.rescuedKg,
        Spoiled: r.spoiledKg,
        Co2e: Number(r.co2eSavedKg.toFixed(0)),
      }));
  }, [records]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return records.filter((r) => {
      if (strategyFilter !== 'all' && r.strategy !== strategyFilter) return false;
      if (q && !r.scenarioName.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [records, searchQuery, strategyFilter]);

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#DCDCD4] pb-3">
        <h1 className="font-display text-2xl font-bold tracking-tight text-[#141615]">
          Saved Food Impact
        </h1>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onRestoreSeedLedger}
            className="inline-flex items-center gap-1.5 rounded-[3px] border border-[#DCDCD4] bg-[#FFFFFF] px-3.5 py-2 text-xs font-semibold text-[#141615] hover:bg-[#ECECE6] whitespace-nowrap"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Restore Sample History</span>
          </button>
          <button
            type="button"
            onClick={onClearLedger}
            disabled={records.length === 0}
            className="inline-flex items-center gap-1.5 rounded-[3px] border border-[#E9B9AB] bg-[#FDF0EC] px-3.5 py-2 text-xs font-semibold text-[#9A3412] hover:bg-[#F9E1DA] disabled:opacity-40 whitespace-nowrap"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Clear Ledger</span>
          </button>
        </div>
      </div>

      {/* 4-Column Hairline KPI Strip */}
      <section
        aria-label="Cumulative food rescue impact"
        className="grid grid-cols-1 overflow-hidden rounded-[4px] border border-[#DCDCD4] bg-[#FFFFFF] sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[#DCDCD4]"
      >
        <div className="p-5">
          <p className="text-[11px] font-medium uppercase tracking-wider text-[#5C605D]">
            Total Food Saved
          </p>
          <p className="mt-2 font-mono text-3xl font-bold text-[#14532D] tabular-nums">
            {summary.totalRescuedKg.toLocaleString()} kg
          </p>
          <p className="mt-1 text-xs text-[#5C605D]">
            Across <span className="font-mono font-semibold text-[#141615]">{records.length}</span> runs
          </p>
        </div>

        <div className="p-5">
          <p className="text-[11px] font-medium uppercase tracking-wider text-[#5C605D]">
            Meals Delivered
          </p>
          <p className="mt-2 font-mono text-3xl font-bold text-[#141615] tabular-nums">
            {summary.totalMeals.toLocaleString()}
          </p>
          <p className="mt-1 text-xs text-[#5C605D]">
            Cold quality <span className="font-mono font-semibold text-[#14532D]">{summary.avgCompliance}%</span>
          </p>
        </div>

        <div className="p-5">
          <p className="text-[11px] font-medium uppercase tracking-wider text-[#5C605D]">
            CO2e Prevented
          </p>
          <p className="mt-2 font-mono text-3xl font-bold text-[#14532D] tabular-nums">
            {summary.totalCo2eKg.toLocaleString()}{' '}
            <span className="text-sm font-semibold text-[#5C605D]">kg</span>
          </p>
          <p className="mt-1 text-xs text-[#5C605D]">Kept out of landfills</p>
        </div>

        <div className="p-5">
          <p className="text-[11px] font-medium uppercase tracking-wider text-[#5C605D]">
            Extra Saved vs GPS
          </p>
          <p className="mt-2 font-mono text-3xl font-bold text-[#141615] tabular-nums">
            +{summary.totalExtraSaved} kg
          </p>
          <p className="mt-1 text-xs text-[#5C605D]">Beats standard routing</p>
        </div>
      </section>

      {records.length === 0 ? (
        <section className="rounded-[4px] border border-[#DCDCD4] bg-[#FFFFFF] p-12 text-center">
          <h2 className="font-display text-base font-bold text-[#141615]">
            No Dispatch Runs Committed Yet
          </h2>
          <p className="mt-1 text-xs text-[#5C605D]">
            Optimize a surplus rescue scenario on the Dispatch Map and commit the batch to record measurable waste reduction.
          </p>
          <div className="mt-5 flex justify-center gap-3">
            <button
              type="button"
              onClick={onGoToDispatch}
              className="rounded-[3px] bg-[#14532D] px-4 py-2 text-xs font-semibold text-[#FFFFFF] hover:bg-[#104224]"
            >
              Open Dispatch Map
            </button>
            <button
              type="button"
              onClick={onRestoreSeedLedger}
              className="rounded-[3px] border border-[#DCDCD4] bg-[#FFFFFF] px-4 py-2 text-xs font-semibold text-[#141615] hover:bg-[#F4F4F0]"
            >
              Restore Sample History
            </button>
          </div>
        </section>
      ) : (
        <>
          <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="lg:col-span-6 rounded-[4px] border border-[#DCDCD4] bg-[#FFFFFF] p-5">
              <div className="mb-4 flex items-center justify-between border-b border-[#E8E8E2] pb-2">
                <h2 className="text-xs font-bold uppercase tracking-wider text-[#141615]">
                  Rescued vs Spoiled Mass per Dispatch
                </h2>
                <span className="font-mono text-[11px] text-[#5C605D]">kg</span>
              </div>
              <div className="h-60 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartSeries} margin={{ top: 8, right: 12, left: -14, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E8E8E2" vertical={false} />
                    <XAxis dataKey="run" tick={{ fontSize: 11, fill: '#5C605D' }} />
                    <YAxis tick={{ fontSize: 11, fill: '#5C605D' }} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#FFFFFF',
                        borderColor: '#DCDCD4',
                        borderRadius: '3px',
                        fontSize: '12px',
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: '11px' }} />
                    <Bar dataKey="Rescued" stackId="m" fill="#14532D" isAnimationActive={false} />
                    <Bar
                      dataKey="Spoiled"
                      stackId="m"
                      fill="#B91C1C"
                      radius={[2, 2, 0, 0]}
                      isAnimationActive={false}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="lg:col-span-6 rounded-[4px] border border-[#DCDCD4] bg-[#FFFFFF] p-5">
              <div className="mb-4 flex items-center justify-between border-b border-[#E8E8E2] pb-2">
                <h2 className="text-xs font-bold uppercase tracking-wider text-[#141615]">
                  Avoided Methane & Supply-Chain CO2e
                </h2>
                <span className="font-mono text-[11px] text-[#5C605D]">kg CO2e</span>
              </div>
              <div className="h-60 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={chartSeries} margin={{ top: 8, right: 12, left: -14, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E8E8E2" vertical={false} />
                    <XAxis dataKey="run" tick={{ fontSize: 11, fill: '#5C605D' }} />
                    <YAxis tick={{ fontSize: 11, fill: '#5C605D' }} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#FFFFFF',
                        borderColor: '#DCDCD4',
                        borderRadius: '3px',
                        fontSize: '12px',
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="Co2e"
                      name="Avoided CO2e (kg)"
                      stroke="#14532D"
                      fill="#DCECE0"
                      strokeWidth={2}
                      isAnimationActive={false}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>
          </section>

          <section className="rounded-[4px] border border-[#DCDCD4] bg-[#FFFFFF] overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCDCD4] px-5 py-3.5">
              <div>
                <h2 className="font-display text-sm font-bold text-[#141615]">
                  Committed Dispatch Runs ({filtered.length})
                </h2>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="relative">
                  <Search
                    className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#5C605D]"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    aria-label="Search dispatch ledger"
                    placeholder="Filter scenario..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="rounded-[3px] border border-[#DCDCD4] bg-[#FFFFFF] py-1.5 pl-8 pr-3 text-xs text-[#141615] focus:border-[#14532D] focus:outline-none"
                  />
                </div>

                <div className="inline-flex rounded-[3px] bg-[#F4F4F0] p-0.5 text-xs">
                  {(
                    [
                      { id: 'all', label: 'All Runs' },
                      { id: 'decay_aware', label: 'Decay-Aware' },
                      { id: 'naive_distance', label: 'Baseline' },
                    ] as const
                  ).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setStrategyFilter(t.id)}
                      className={`rounded-[2px] px-2.5 py-1 font-medium whitespace-nowrap ${
                        strategyFilter === t.id
                          ? 'bg-[#FFFFFF] text-[#141615] font-semibold'
                          : 'text-[#5C605D] hover:text-[#141615]'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[780px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[#DCDCD4] bg-[#F4F4F0] text-[11px] uppercase tracking-wider text-[#5C605D]">
                    <th className="px-4 py-2.5 font-semibold">Scenario</th>
                    <th className="px-4 py-2.5 font-semibold">Solver</th>
                    <th className="px-4 py-2.5 font-semibold text-right">Rescued</th>
                    <th className="px-4 py-2.5 font-semibold text-right">Spoiled</th>
                    <th className="px-4 py-2.5 font-semibold text-right">Meals</th>
                    <th className="px-4 py-2.5 font-semibold text-right">CO2e Saved</th>
                    <th className="px-4 py-2.5 font-semibold text-right">Cold Comp.</th>
                    <th className="px-4 py-2.5 font-semibold text-right">vs Naive</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E8E8E2]">
                  {filtered.map((rec) => (
                    <tr key={rec.id} className="hover:bg-[#F7F7F3]">
                      <td className="px-4 py-3">
                        <p className="font-semibold text-[#141615]">{rec.scenarioName}</p>
                        <p className="font-mono text-[11px] text-[#5C605D]">
                          {new Date(rec.timestamp).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}{' '}
                          · {rec.activeVehicles} vans · {rec.totalDistanceKm} km
                        </p>
                      </td>
                      <td className="px-4 py-3 font-medium">
                        {rec.strategy === 'decay_aware' ? (
                          <span className="text-[#14532D]">Decay-Aware</span>
                        ) : (
                          <span className="text-[#5C605D]">Naive Baseline</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-[#14532D]">
                        {rec.rescuedKg} kg
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-[#B91C1C]">
                        {rec.spoiledKg} kg
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-[#141615]">
                        {rec.mealsRescued.toLocaleString()}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-[#141615]">
                        {rec.co2eSavedKg} kg
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-[#5C605D]">
                        {rec.coldChainCompliancePct}%
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-[#14532D]">
                        {rec.extraKgVsBaseline >= 0
                          ? `+${rec.extraKgVsBaseline} kg`
                          : `${rec.extraKgVsBaseline} kg`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
