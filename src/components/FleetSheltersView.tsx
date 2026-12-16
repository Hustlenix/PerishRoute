import { RotateCcw, Snowflake, Flame, Truck } from 'lucide-react';
import type { RecipientShelter, RescueVehicle } from '../engine/types';

interface FleetSheltersViewProps {
  vehicles: RescueVehicle[];
  shelters: RecipientShelter[];
  onUpdateVehicle: (updated: RescueVehicle) => void;
  onUpdateShelter: (updated: RecipientShelter) => void;
  onResetDefaults: () => void;
}

export function FleetSheltersView({
  vehicles,
  shelters,
  onUpdateVehicle,
  onUpdateShelter,
  onResetDefaults,
}: FleetSheltersViewProps) {
  return (
    <div className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#DCDCD4] pb-3">
        <h1 className="font-display text-2xl font-bold tracking-tight text-[#141615]">
          Trucks & Food Hubs
        </h1>

        <button
          type="button"
          onClick={onResetDefaults}
          className="inline-flex items-center gap-1.5 rounded-[3px] border border-[#DCDCD4] bg-[#FFFFFF] px-3.5 py-2 text-xs font-semibold text-[#141615] hover:bg-[#ECECE6] whitespace-nowrap"
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Reset City Fleet</span>
        </button>
      </div>

      {/* Rescue Fleet Cards */}
      <section className="space-y-3">
        <h2 className="text-xs font-bold uppercase tracking-wider text-[#141615]">
          Dispatch Fleet ({vehicles.filter((v) => v.active).length} of {vehicles.length} Active)
        </h2>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {vehicles.map((v) => (
            <div
              key={v.id}
              className={`rounded-[4px] border p-4 space-y-3 transition-colors ${
                v.active
                  ? 'border-[#DCDCD4] bg-[#FFFFFF]'
                  : 'border-[#DCDCD4] bg-[#F4F4F0] opacity-70'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Truck className="h-4 w-4" style={{ color: v.color }} aria-hidden="true" />
                  <span className="font-mono text-sm font-bold text-[#141615]">{v.callSign}</span>
                </div>
                <button
                  type="button"
                  onClick={() => onUpdateVehicle({ ...v, active: !v.active })}
                  aria-pressed={v.active}
                  className={`rounded-[3px] px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap ${
                    v.active
                      ? 'bg-[#ECF5EE] text-[#14532D] border border-[#B6D7BE]'
                      : 'bg-[#FDF0EC] text-[#9A3412] border border-[#E9B9AB]'
                  }`}
                >
                  {v.active ? 'Online' : 'Offline'}
                </button>
              </div>

              <p className="text-xs text-[#5C605D]">Driver: {v.driverName}</p>

              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <div>
                  <label
                    htmlFor={`cap-${v.id}`}
                    className="block text-[11px] font-medium text-[#5C605D]"
                  >
                    Payload (kg)
                  </label>
                  <input
                    id={`cap-${v.id}`}
                    type="number"
                    min={40}
                    max={600}
                    value={v.capacityKg}
                    onChange={(e) =>
                      onUpdateVehicle({
                        ...v,
                        capacityKg: Math.max(40, Number(e.target.value) || 40),
                      })
                    }
                    className="mt-1 block w-full rounded-[3px] border border-[#DCDCD4] bg-[#FFFFFF] px-2.5 py-1 font-mono text-xs text-[#141615] focus:border-[#14532D] focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor={`spd-${v.id}`}
                    className="block text-[11px] font-medium text-[#5C605D]"
                  >
                    Speed (km/h)
                  </label>
                  <input
                    id={`spd-${v.id}`}
                    type="number"
                    min={10}
                    max={60}
                    value={v.speedKmh}
                    onChange={(e) =>
                      onUpdateVehicle({
                        ...v,
                        speedKmh: Math.max(10, Number(e.target.value) || 10),
                      })
                    }
                    className="mt-1 block w-full rounded-[3px] border border-[#DCDCD4] bg-[#FFFFFF] px-2.5 py-1 font-mono text-xs text-[#141615] focus:border-[#14532D] focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex items-center gap-3 pt-1 text-xs">
                <label className="inline-flex items-center gap-1.5 text-[#141615]">
                  <input
                    type="checkbox"
                    checked={v.refrigerated}
                    onChange={(e) => onUpdateVehicle({ ...v, refrigerated: e.target.checked })}
                    className="h-3.5 w-3.5 accent-[#14532D]"
                  />
                  <Snowflake className="h-3 w-3 text-[#1D4ED8]" aria-hidden="true" />
                  <span>Cold</span>
                </label>

                <label className="inline-flex items-center gap-1.5 text-[#141615]">
                  <input
                    type="checkbox"
                    checked={v.insulatedHot}
                    onChange={(e) => onUpdateVehicle({ ...v, insulatedHot: e.target.checked })}
                    className="h-3.5 w-3.5 accent-[#14532D]"
                  />
                  <Flame className="h-3 w-3 text-[#B45309]" aria-hidden="true" />
                  <span>Hot-Box</span>
                </label>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Recipient Shelters Matrix */}
      <section className="rounded-[4px] border border-[#DCDCD4] bg-[#FFFFFF] overflow-hidden">
        <div className="border-b border-[#DCDCD4] px-5 py-3.5">
          <h2 className="font-display text-sm font-bold text-[#141615]">
            Recipient Pantries & Cold-Chain Storage
          </h2>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[700px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#DCDCD4] bg-[#F4F4F0] text-[11px] uppercase tracking-wider text-[#5C605D]">
                <th className="px-4 py-2.5 font-semibold">Shelter / Pantry</th>
                <th className="px-4 py-2.5 font-semibold">Intake Cap (kg)</th>
                <th className="px-4 py-2.5 font-semibold text-center">Cold Storage</th>
                <th className="px-4 py-2.5 font-semibold text-center">Hot Serving</th>
                <th className="px-4 py-2.5 font-semibold">Need Priority</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E8E8E2]">
              {shelters.map((s) => (
                <tr key={s.id} className="hover:bg-[#F7F7F3]">
                  <td className="px-4 py-3">
                    <p className="font-semibold text-[#141615]">{s.name}</p>
                    <p className="text-[11px] text-[#5C605D]">{s.neighborhood}</p>
                  </td>
                  <td className="px-4 py-3">
                    <input
                      type="number"
                      aria-label={`Intake capacity for ${s.name}`}
                      min={20}
                      max={600}
                      value={s.capacityKg}
                      onChange={(e) =>
                        onUpdateShelter({
                          ...s,
                          capacityKg: Math.max(20, Number(e.target.value) || 20),
                        })
                      }
                      className="w-24 rounded-[3px] border border-[#DCDCD4] bg-[#FFFFFF] px-2.5 py-1 font-mono text-xs text-[#141615] focus:border-[#14532D] focus:outline-none"
                    />
                  </td>
                  <td className="px-4 py-3 text-center">
                    <input
                      type="checkbox"
                      aria-label={`Cold storage for ${s.name}`}
                      checked={s.acceptsCold}
                      onChange={(e) => onUpdateShelter({ ...s, acceptsCold: e.target.checked })}
                      className="h-4 w-4 accent-[#14532D]"
                    />
                  </td>
                  <td className="px-4 py-3 text-center">
                    <input
                      type="checkbox"
                      aria-label={`Hot serving for ${s.name}`}
                      checked={s.acceptsHot}
                      onChange={(e) => onUpdateShelter({ ...s, acceptsHot: e.target.checked })}
                      className="h-4 w-4 accent-[#14532D]"
                    />
                  </td>
                  <td className="px-4 py-3 font-mono text-xs tabular-nums text-[#5C605D]">
                    {s.urgentNeedFactor.toFixed(2)}×
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
