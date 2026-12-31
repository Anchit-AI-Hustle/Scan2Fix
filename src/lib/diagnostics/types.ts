export type ApplianceCategory =
  | "lighting"
  | "smart_bt"
  | "ac"
  | "fridge"
  | "tv"
  | "washer"
  | "microwave"
  | "geyser"
  | "inverter"
  | "car"
  | "custom";

export type TransportType = "simulator" | "ble" | "serial" | "manual";

export type ConnectionStatus = "disconnected" | "connecting" | "connected";

export type MetricStatus = "pass" | "warn" | "fail" | "unsupported";

export type SeverityLevel = "critical" | "high" | "medium" | "low";

export type ChecklistStatus = "unchecked" | "ok" | "issue";

export type DirectFixActionId =
  | "led_pwm_reset"
  | "led_thermal_cap"
  | "led_ble_resync"
  | "bt_gatt_refresh"
  | "bt_eco_mode"
  | "bt_soft_reboot"
  | "plug_power_cycle"
  | "obd_clear_dtc";

export interface BleDeviceProfile {
  name: string;
  id: string;
  manufacturer?: string;
  model?: string;
  firmware?: string;
  batteryPct?: number | null;
  handshakeMs: number;
  services: string[];
  writableCharacteristics: number;
  connectedAt: string;
}

export interface DirectFixResult {
  actionId: DirectFixActionId;
  faultCode: string;
  label: string;
  ok: boolean;
  summary: string;
  commandSent: string;
  timestamp: string;
}

export interface ApplianceProfile {
  id: string;
  name: string;
  category: ApplianceCategory;
  brand: string;
  model: string;
  serialOrVin: string;
  ratedVoltageV: number;
  ratedPowerW: number;
  ratedCurrentA: number;
  ageYears: number;
  location: string;
  notes: string;
  createdAt: string;
}

export interface TelemetryMetricDef {
  id: string;
  code: string;
  name: string;
  unit: string;
  normalMin: number;
  normalMax: number;
  warnMin: number;
  warnMax: number;
  description: string;
  subsystemId: string;
}

export interface SensorReading {
  id: string;
  value: number | null;
  rawFrame: string;
  supported: boolean;
  status: MetricStatus;
  timestamp: number;
}

export interface FaultCode {
  code: string;
  source: "telemetry" | "manual" | "blink" | "obd" | "ble";
  applianceCategory: ApplianceCategory | "universal";
  brands: string[];
  title: string;
  severity: SeverityLevel;
  subsystemId: string;
  symptoms: string;
  probableCauses: string[];
  diySteps: string[];
  safetyWarning: string;
  estimatedCostInr: [number, number];
  autoFixAction?: DirectFixActionId;
  autoFixLabel?: string;
}

export interface SubsystemScore {
  id: string;
  name: string;
  score: number;
  status: "optimal" | "attention" | "critical";
  summary: string;
  deductions: string[];
}

export interface ChecklistItem {
  id: string;
  subsystemId: string;
  label: string;
  hint: string;
  safetyNote?: string;
  status: ChecklistStatus;
}

export interface AcousticSample {
  timestamp: number;
  peakHz: number;
  rmsDb: number;
  anomalyScore: number;
  verdict: "normal" | "hum" | "rattle" | "whine";
  notes: string;
}

export interface ReadinessCheck {
  id: string;
  name: string;
  supported: boolean;
  complete: boolean;
  detail: string;
}

export interface ScanStage {
  id: number;
  label: string;
  detail: string;
  status: "idle" | "active" | "done";
}

export interface RepairItem {
  id: string;
  code: string;
  title: string;
  subsystemId: string;
  severity: SeverityLevel;
  estimatedCostInr: [number, number];
  diyPossible: boolean;
  autoFixAction?: DirectFixActionId;
  autoFixLabel?: string;
  safetyWarning: string;
  steps: string[];
  priorityScore: number;
}

export interface DiagnosticReport {
  id: string;
  timestamp: string;
  applianceId: string;
  applianceName: string;
  applianceCategory: ApplianceCategory;
  transportUsed: TransportType;
  protocol: string;
  overallScore: number;
  grade: "A+" | "A" | "B" | "C" | "D" | "F";
  verdict: string;
  sensors: Record<string, SensorReading>;
  faults: FaultCode[];
  subsystems: SubsystemScore[];
  repairs: RepairItem[];
  readiness: {
    alertActive: boolean;
    checks: ReadinessCheck[];
  };
  acoustic: AcousticSample | null;
  checklist: ChecklistItem[];
}

export interface ScanSnapshot {
  id: string;
  label: string;
  savedAt: string;
  applianceId: string;
  applianceName: string;
  applianceCategory: ApplianceCategory;
  overallScore: number;
  grade: DiagnosticReport["grade"];
  faultCount: number;
  report: DiagnosticReport;
}

export interface LiveDataPoint {
  time: string;
  timestamp: number;
  voltage: number;
  current: number;
  power: number;
  powerFactor: number;
  temp: number;
}

export interface SimulatorPreset {
  id: string;
  label: string;
  category: ApplianceCategory;
  description: string;
  defaultAppliance: Omit<ApplianceProfile, "id" | "createdAt">;
  baseMetrics: Record<string, number>;
  faultCodes: string[];
  acousticVerdict: AcousticSample["verdict"];
  acousticPeakHz: number;
  acousticRmsDb: number;
}
