import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { createSeedAuditRecords, CRISIS_SCENARIOS } from '../engine/seedNetwork';
import type {
  RecipientShelter,
  RescueAuditRecord,
  RescueVehicle,
  SolverStrategy,
  SurplusDrop,
} from '../engine/types';

interface PerishRouteDb extends DBSchema {
  auditLedger: {
    key: string;
    value: RescueAuditRecord;
    indexes: { 'by-timestamp': number };
  };
  workspace: {
    key: string;
    value: unknown;
  };
}

const DB_NAME = 'perishroute-local-db';
const DB_VERSION = 1;

let dbPromise: Promise<IDBPDatabase<PerishRouteDb>> | null = null;

function getDb(): Promise<IDBPDatabase<PerishRouteDb>> {
  if (!dbPromise) {
    dbPromise = openDB<PerishRouteDb>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('auditLedger')) {
          const store = db.createObjectStore('auditLedger', { keyPath: 'id' });
          store.createIndex('by-timestamp', 'timestamp');
        }
        if (!db.objectStoreNames.contains('workspace')) {
          db.createObjectStore('workspace');
        }
      },
    });
  }
  return dbPromise;
}

export interface PersistedWorkspaceState {
  scenarioId: string;
  strategy: SolverStrategy;
  clockMin: number;
  drops: SurplusDrop[];
  vehicles: RescueVehicle[];
  shelters: RecipientShelter[];
  auditRecords: RescueAuditRecord[];
}

export async function initializeAndLoadWorkspace(): Promise<PersistedWorkspaceState> {
  const defaultScenario = CRISIS_SCENARIOS[0];
  try {
    const db = await getDb();
    const existingSeedFlag = await db.get('workspace', 'seeded');

    let auditRecords = await db.getAllFromIndex('auditLedger', 'by-timestamp');
    if (!existingSeedFlag && auditRecords.length === 0) {
      const seeds = createSeedAuditRecords();
      const tx = db.transaction(['auditLedger', 'workspace'], 'readwrite');
      for (const rec of seeds) {
        await tx.objectStore('auditLedger').put(rec);
      }
      await tx.objectStore('workspace').put(true, 'seeded');
      await tx.done;
      auditRecords = seeds;
    }

    const savedScenarioId =
      ((await db.get('workspace', 'scenarioId')) as string | undefined) ?? defaultScenario.id;
    const savedStrategy =
      ((await db.get('workspace', 'strategy')) as SolverStrategy | undefined) ?? 'decay_aware';
    const savedClockMin =
      ((await db.get('workspace', 'clockMin')) as number | undefined) ?? defaultScenario.clockMin;
    const savedDrops =
      ((await db.get('workspace', 'drops')) as SurplusDrop[] | undefined) ?? defaultScenario.drops;
    const savedVehicles =
      ((await db.get('workspace', 'vehicles')) as RescueVehicle[] | undefined) ??
      defaultScenario.vehicles;
    const savedShelters =
      ((await db.get('workspace', 'shelters')) as RecipientShelter[] | undefined) ??
      defaultScenario.shelters;

    return {
      scenarioId: savedScenarioId,
      strategy: savedStrategy,
      clockMin: savedClockMin,
      drops: savedDrops,
      vehicles: savedVehicles,
      shelters: savedShelters,
      auditRecords: auditRecords.sort((a, b) => b.timestamp - a.timestamp),
    };
  } catch {
    return {
      scenarioId: defaultScenario.id,
      strategy: 'decay_aware',
      clockMin: defaultScenario.clockMin,
      drops: defaultScenario.drops,
      vehicles: defaultScenario.vehicles,
      shelters: defaultScenario.shelters,
      auditRecords: createSeedAuditRecords().sort((a, b) => b.timestamp - a.timestamp),
    };
  }
}

export async function persistWorkspaceSnapshot(
  patch: Partial<Omit<PersistedWorkspaceState, 'auditRecords'>>
): Promise<void> {
  try {
    const db = await getDb();
    const tx = db.transaction('workspace', 'readwrite');
    if (patch.scenarioId !== undefined) await tx.store.put(patch.scenarioId, 'scenarioId');
    if (patch.strategy !== undefined) await tx.store.put(patch.strategy, 'strategy');
    if (patch.clockMin !== undefined) await tx.store.put(patch.clockMin, 'clockMin');
    if (patch.drops !== undefined) await tx.store.put(patch.drops, 'drops');
    if (patch.vehicles !== undefined) await tx.store.put(patch.vehicles, 'vehicles');
    if (patch.shelters !== undefined) await tx.store.put(patch.shelters, 'shelters');
    await tx.done;
  } catch {
    // Non-fatal fallback
  }
}

export async function saveAuditRecord(record: RescueAuditRecord): Promise<void> {
  try {
    const db = await getDb();
    await db.put('auditLedger', record);
  } catch {
    // Non-fatal fallback
  }
}

export async function clearAuditLedger(): Promise<void> {
  try {
    const db = await getDb();
    await db.clear('auditLedger');
  } catch {
    // Ignore
  }
}

export async function restoreSeedAuditLedger(): Promise<RescueAuditRecord[]> {
  const seeds = createSeedAuditRecords().sort((a, b) => b.timestamp - a.timestamp);
  try {
    const db = await getDb();
    const tx = db.transaction('auditLedger', 'readwrite');
    await tx.store.clear();
    for (const r of seeds) {
      await tx.store.put(r);
    }
    await tx.done;
  } catch {
    // Ignore
  }
  return seeds;
}
