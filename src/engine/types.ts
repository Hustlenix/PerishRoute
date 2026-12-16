export type FoodCategory =
  | 'dairy_cold'
  | 'hot_prepared'
  | 'fresh_produce'
  | 'bakery_ambient'
  | 'dry_pantry';

export type StorageRequirement = 'refrigerated' | 'insulated_hot' | 'ambient';

export type SolverStrategy = 'decay_aware' | 'naive_distance';

export interface GeoPoint {
  x: number; // km east (0..16)
  y: number; // km north (0..11)
}

export interface FoodCategoryMeta {
  id: FoodCategory;
  label: string;
  shortLabel: string;
  requiredStorage: StorageRequirement;
  refTempC: number;
  baseShelfLifeMin: number; // minutes from 100% to 0% at refTempC
  q10: number;
  servingsPerKg: number;
  co2ePerKgAvoided: number; // ReFED / EPA lifecycle kg CO2e saved per kg rescued
}

export interface SurplusDrop {
  id: string;
  donorName: string;
  neighborhood: string;
  coords: GeoPoint;
  category: FoodCategory;
  itemSummary: string;
  massKg: number;
  initialFreshnessPct: number; // 0..100 at simulation clock 0
  ambientTempC: number;
  coldStorageOnSite: boolean;
  pickupWindowEndMin: number; // minutes from simulation clock 0
}

export interface RescueVehicle {
  id: string;
  callSign: string;
  driverName: string;
  depotCoords: GeoPoint;
  capacityKg: number;
  speedKmh: number;
  refrigerated: boolean;
  insulatedHot: boolean;
  active: boolean;
  color: string;
}

export interface RecipientShelter {
  id: string;
  name: string;
  neighborhood: string;
  coords: GeoPoint;
  capacityKg: number;
  acceptsCold: boolean;
  acceptsHot: boolean;
  urgentNeedFactor: number; // 1.0 .. 1.5 priority weighting
}

export interface RouteStop {
  id: string;
  kind: 'pickup' | 'dropoff';
  dropId: string;
  shelterId: string;
  locationName: string;
  coords: GeoPoint;
  arrivalMin: number;
  freshnessAtStopPct: number;
  massDeltaKg: number;
  loadAfterKg: number;
  coldChainCompliant: boolean;
  spoiledOnArrival: boolean;
}

export interface VehicleRoute {
  vehicleId: string;
  callSign: string;
  color: string;
  stops: RouteStop[];
  totalDistanceKm: number;
  peakLoadKg: number;
  rescuedMassKg: number;
  spoiledMassKg: number;
  finishMin: number;
}

export interface RejectedDrop {
  dropId: string;
  donorName: string;
  itemSummary: string;
  massKg: number;
  reason: string;
}

export interface DispatchPlan {
  strategy: SolverStrategy;
  clockMin: number;
  routes: VehicleRoute[];
  rejectedDrops: RejectedDrop[];
  totalRescuedKg: number;
  totalSpoiledKg: number;
  totalMealsRescued: number;
  totalCo2eSavedKg: number;
  totalDistanceKm: number;
  coldChainCompliancePct: number;
  avgDeliveryFreshnessPct: number;
  solveTimeMs: number;
}

export interface StrategyComparison {
  activePlan: DispatchPlan;
  baselinePlan: DispatchPlan;
  optimizedPlan: DispatchPlan;
  extraKgSaved: number;
  extraMealsSaved: number;
  extraCo2eKgSaved: number;
  spoilageReductionPct: number;
}

export interface RescueAuditRecord {
  id: string;
  timestamp: number;
  scenarioName: string;
  strategy: SolverStrategy;
  rescuedKg: number;
  spoiledKg: number;
  mealsRescued: number;
  co2eSavedKg: number;
  totalDistanceKm: number;
  coldChainCompliancePct: number;
  extraKgVsBaseline: number;
  activeVehicles: number;
  stopsCompleted: number;
}

export interface CrisisScenarioPreset {
  id: string;
  name: string;
  subtitle: string;
  ambientTempC: number;
  clockMin: number;
  drops: SurplusDrop[];
  vehicles: RescueVehicle[];
  shelters: RecipientShelter[];
}
