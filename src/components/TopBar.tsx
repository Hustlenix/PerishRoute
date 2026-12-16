import { Download } from 'lucide-react';

export type AppView = 'dispatch' | 'queue' | 'fleet' | 'ledger';

interface TopBarProps {
  activeView: AppView;
  onNavigate: (view: AppView) => void;
  onExportCsv: () => void;
  auditCount: number;
}

const NAV_ITEMS: Array<{ id: AppView; label: string }> = [
  { id: 'dispatch', label: 'Live 3D City' },
  { id: 'queue', label: 'Food Drops' },
  { id: 'fleet', label: 'Trucks & Hubs' },
  { id: 'ledger', label: 'Impact' },
];

export function TopBar({ activeView, onNavigate, onExportCsv, auditCount }: TopBarProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-[#DCDCD4] bg-[#FFFFFF]">
      <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between gap-8 px-4 sm:px-6 lg:px-8">
        <a
          href="#dispatch"
          onClick={(e) => {
            e.preventDefault();
            onNavigate('dispatch');
          }}
          className="font-display text-lg font-bold tracking-tight text-[#141615] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#141615]"
        >
          PerishRoute
        </a>

        <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-7">
          {NAV_ITEMS.map((item) => {
            const isActive = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`relative py-4 text-[13px] font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#141615] ${
                  isActive ? 'text-[#141615]' : 'text-[#5C605D] hover:text-[#141615]'
                }`}
              >
                {item.label}
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 bottom-0 h-[2px] bg-[#14532D]"
                  />
                )}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={onExportCsv}
            disabled={auditCount === 0}
            className="inline-flex items-center gap-2 rounded-[3px] bg-[#141615] px-3.5 py-1.5 text-xs font-medium text-[#FFFFFF] transition-colors hover:bg-[#2A2D2B] disabled:cursor-not-allowed disabled:opacity-35 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#141615] focus-visible:ring-offset-2"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* Compact mobile navigation (< md) */}
      <nav
        aria-label="Mobile navigation"
        className="grid grid-cols-4 border-t border-[#E8E8E2] bg-[#FFFFFF] md:hidden"
      >
        {NAV_ITEMS.map((item) => {
          const isActive = activeView === item.id;
          return (
            <button
              key={`mobile-${item.id}`}
              type="button"
              onClick={() => onNavigate(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`relative py-2.5 text-center text-[11px] font-medium transition-colors whitespace-nowrap ${
                isActive ? 'text-[#141615] font-semibold' : 'text-[#5C605D]'
              }`}
            >
              {item.label}
              {isActive && (
                <span aria-hidden="true" className="absolute inset-x-2 bottom-0 h-[2px] bg-[#14532D]" />
              )}
            </button>
          );
        })}
      </nav>
    </header>
  );
}
