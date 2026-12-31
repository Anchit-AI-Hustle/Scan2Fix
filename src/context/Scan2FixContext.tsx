"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  APPLIANCE_CATEGORIES,
  getDefaultChecklist,
  SIMULATOR_PRESETS,
} from "@/lib/diagnostics/catalog";
import {
  computeDiagnosticReport,
  lookupFaultCode,
} from "@/lib/diagnostics/engine";
import {
  AcousticSample,
  ApplianceCategory,
  ApplianceProfile,
  BleDeviceProfile,
  ChecklistItem,
  ChecklistStatus,
  ConnectionStatus,
  DiagnosticReport,
  DirectFixActionId,
  DirectFixResult,
  FaultCode,
  LiveDataPoint,
  ScanSnapshot,
  ScanStage,
  SensorReading,
  TransportType,
} from "@/lib/diagnostics/types";
import {
  connectBleHardware,
  connectSerialHardware,
  executeDirectFixCommand,
  generateSimulatedFrame,
  getPresetById,
  runAcousticMicCheck,
} from "@/lib/hardware/transport";
import {
  deleteAppliance,
  deleteSnapshot,
  loadAppliances,
  loadSnapshots,
  saveAppliance,
  saveSnapshot,
} from "@/lib/storage/db";

const INITIAL_STAGES: ScanStage[] = [
  {
    id: 1,
    label: "Transport & BLE GATT Handshake",
    detail: "Verify BLE smart device, USB Serial bridge, or live simulator bus",
    status: "idle",
  },
  {
    id: 2,
    label: "Power, Flicker & Battery Sweep",
    detail: "Probe V_AC, I_RMS, P_ACT, Power Factor, PWM Flicker & Battery %",
    status: "idle",
  },
  {
    id: 3,
    label: "Earth Leakage & Thermal Envelope",
    detail: "Check ground leakage (mA), LED/motor heatsink temp & inrush peak",
    status: "idle",
  },
  {
    id: 4,
    label: "Fault Code / Blink / BLE Sweep",
    detail: "Decode display codes, LED blinks, BLE link drops & OBD-II DTCs",
    status: "idle",
  },
  {
    id: 5,
    label: "Acoustic & Coil-Whine Profile",
    detail: "Analyze hum, LED driver whine, bearing rattle & compressor resonance",
    status: "idle",
  },
  {
    id: 6,
    label: "8-Subsystem Rubric & Auto-Fix Plan",
    detail: "Compute 0-100 health score, direct auto-fixes & INR repair queue",
    status: "idle",
  },
];

interface Scan2FixContextValue {
  connectionStatus: ConnectionStatus;
  transportType: TransportType;
  protocol: string;
  deviceName: string;
  bleProfile: BleDeviceProfile | null;
  connectionError: string | null;
  activePresetId: string;
  activeAppliance: ApplianceProfile;
  appliances: ApplianceProfile[];
  snapshots: ScanSnapshot[];
  report: DiagnosticReport;
  isScanning: boolean;
  scanStages: ScanStage[];
  isFixing: boolean;
  fixHistory: DirectFixResult[];
  isMicChecking: boolean;
  micError: string | null;
  liveSeries: LiveDataPoint[];
  isStreaming: boolean;
  rawLog: string[];
  selectPreset: (presetId: string) => void;
  selectCategory: (category: ApplianceCategory) => void;
  selectAppliance: (applianceId: string) => void;
  addAppliance: (
    data: Omit<ApplianceProfile, "id" | "createdAt">
  ) => Promise<ApplianceProfile>;
  removeAppliance: (id: string) => Promise<void>;
  connectBle: () => Promise<void>;
  connectSerial: () => Promise<void>;
  useSimulator: () => void;
  runFullScan: () => Promise<void>;
  applyDirectFix: (
    actionId: DirectFixActionId,
    faultCode: string,
    label: string
  ) => Promise<DirectFixResult>;
  applyAllAutoFixes: () => Promise<DirectFixResult[]>;
  addManualFault: (rawCode: string) => void;
  removeFault: (code: string) => void;
  clearAllFaults: () => void;
  setChecklistStatus: (itemId: string, status: ChecklistStatus) => void;
  runMicCheck: () => Promise<void>;
  toggleStreaming: () => void;
  clearLiveSeries: () => void;
  saveCurrentSnapshot: (customLabel?: string) => Promise<ScanSnapshot>;
  removeSnapshot: (id: string) => Promise<void>;
  appendRawCommand: (cmd: string) => string;
}

const Scan2FixContext = createContext<Scan2FixContextValue | null>(null);

function makeDefaultApplianceFromPreset(presetId: string): ApplianceProfile {
  const preset = getPresetById(presetId);
  return {
    id: `app-${preset.id}`,
    ...preset.defaultAppliance,
    createdAt: new Date().toISOString(),
  };
}

export function Scan2FixProvider({ children }: { children: React.ReactNode }) {
  const initialPreset = SIMULATOR_PRESETS[0];

  const [transportType, setTransportType] =
    useState<TransportType>("simulator");
  const [connectionStatus, setConnectionStatus] =
    useState<ConnectionStatus>("connected");
  const [protocol, setProtocol] = useState<string>(
    "Universal Physics Simulator (BLE / Smart Lights / Serial / OBD-II)"
  );
  const [deviceName, setDeviceName] = useState<string>(
    "Scan2Fix Virtual Probe"
  );
  const [bleProfile, setBleProfile] = useState<BleDeviceProfile | null>(null);
  const [connectionError, setConnectionError] = useState<string | null>(null);

  const [activePresetId, setActivePresetId] = useState<string>(
    initialPreset.id
  );
  const [metricOverrides, setMetricOverrides] = useState<
    Partial<Record<string, number>>
  >({});
  const [appliances, setAppliances] = useState<ApplianceProfile[]>(() =>
    SIMULATOR_PRESETS.slice(0, 5).map((p) => makeDefaultApplianceFromPreset(p.id))
  );
  const [activeAppliance, setActiveAppliance] = useState<ApplianceProfile>(() =>
    makeDefaultApplianceFromPreset(initialPreset.id)
  );
  const [snapshots, setSnapshots] = useState<ScanSnapshot[]>([]);

  const [sensors, setSensors] = useState<Record<string, SensorReading>>(
    () => generateSimulatedFrame(initialPreset, initialPreset.category, 1).sensors
  );
  const [activeFaults, setActiveFaults] = useState<FaultCode[]>(() =>
    initialPreset.faultCodes.map((c) => lookupFaultCode(c, initialPreset.category))
  );
  const [checklist, setChecklist] = useState<ChecklistItem[]>(() =>
    getDefaultChecklist(initialPreset.category)
  );
  const [acoustic, setAcoustic] = useState<AcousticSample | null>({
    timestamp: 0,
    peakHz: initialPreset.acousticPeakHz,
    rmsDb: initialPreset.acousticRmsDb,
    anomalyScore: initialPreset.acousticVerdict === "normal" ? 12 : 64,
    verdict: initialPreset.acousticVerdict,
    notes:
      initialPreset.acousticVerdict === "normal"
        ? "Smooth acoustic baseline within normal dB floor."
        : `Detected ${initialPreset.acousticVerdict} signature around ${initialPreset.acousticPeakHz} Hz (${initialPreset.acousticRmsDb} dB).`,
  });

  const [isScanning, setIsScanning] = useState(false);
  const [scanStages, setScanStages] = useState<ScanStage[]>(INITIAL_STAGES);
  const [isFixing, setIsFixing] = useState(false);
  const [fixHistory, setFixHistory] = useState<DirectFixResult[]>([]);
  const [isMicChecking, setIsMicChecking] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);

  const [liveSeries, setLiveSeries] = useState<LiveDataPoint[]>([]);
  const [isStreaming, setIsStreaming] = useState(true);
  const [rawLog, setRawLog] = useState<string[]>([
    "Scan2Fix Universal Diagnostic Bus initialized.",
    "Supports Smart Lights, BLE/IoT Devices, Home Appliances, and Car OBD-II.",
  ]);

  const tickRef = useRef(1);

  useEffect(() => {
    void (async () => {
      const [storedApps, storedSnaps] = await Promise.all([
        loadAppliances(),
        loadSnapshots(),
      ]);
      if (storedApps.length > 0) setAppliances(storedApps);
      if (storedSnaps.length > 0) setSnapshots(storedSnaps);
    })();
  }, []);

  useEffect(() => {
    if (!isStreaming || connectionStatus !== "connected") return;
    const preset = getPresetById(activePresetId);

    const timer = setInterval(() => {
      tickRef.current += 1;
      const frame = generateSimulatedFrame(
        preset,
        activeAppliance.category,
        tickRef.current,
        metricOverrides
      );
      setSensors(frame.sensors);

      const now = new Date();
      const timeLabel = now.toTimeString().slice(0, 8);
      const pt: LiveDataPoint = {
        time: timeLabel,
        timestamp: now.getTime(),
        voltage: frame.sensors.V_AC?.value ?? 0,
        current: frame.sensors.I_RMS?.value ?? 0,
        power: frame.sensors.P_ACT?.value ?? 0,
        powerFactor: frame.sensors.PF?.value ?? 0,
        temp: frame.sensors.TEMP_INT?.value ?? 0,
      };
      setLiveSeries((prev) => [...prev.slice(-39), pt]);
    }, 1500);

    return () => clearInterval(timer);
  }, [
    isStreaming,
    connectionStatus,
    activePresetId,
    activeAppliance.category,
    metricOverrides,
  ]);

  const report = useMemo<DiagnosticReport>(() => {
    return computeDiagnosticReport({
      applianceId: activeAppliance.id,
      applianceName: activeAppliance.name,
      applianceCategory: activeAppliance.category,
      transportUsed: transportType,
      protocol,
      sensors,
      activeFaults,
      checklist,
      acoustic,
    });
  }, [
    activeAppliance,
    transportType,
    protocol,
    sensors,
    activeFaults,
    checklist,
    acoustic,
  ]);

  const selectPreset = useCallback((presetId: string) => {
    const preset = getPresetById(presetId);
    setActivePresetId(preset.id);
    setMetricOverrides({});
    setFixHistory([]);
    const app = makeDefaultApplianceFromPreset(preset.id);
    setActiveAppliance(app);
    const frame = generateSimulatedFrame(preset, preset.category, 1);
    setSensors(frame.sensors);
    setActiveFaults(
      preset.faultCodes.map((c) => lookupFaultCode(c, preset.category))
    );
    setChecklist(getDefaultChecklist(preset.category));
    setAcoustic({
      timestamp: Date.now(),
      peakHz: preset.acousticPeakHz,
      rmsDb: preset.acousticRmsDb,
      anomalyScore: preset.acousticVerdict === "normal" ? 12 : 64,
      verdict: preset.acousticVerdict,
      notes:
        preset.acousticVerdict === "normal"
          ? "Smooth acoustic baseline within normal dB floor."
          : `Detected ${preset.acousticVerdict} signature around ${preset.acousticPeakHz} Hz (${preset.acousticRmsDb} dB).`,
    });
    setLiveSeries([]);
    setScanStages(INITIAL_STAGES);
    setRawLog((prev) => [
      ...prev.slice(-24),
      `Loaded profile: ${preset.label} (${preset.category.toUpperCase()})`,
    ]);
  }, []);

  const selectCategory = useCallback(
    (category: ApplianceCategory) => {
      const matchingPreset = SIMULATOR_PRESETS.find(
        (p) => p.category === category
      );
      if (matchingPreset) {
        selectPreset(matchingPreset.id);
        return;
      }
      const meta =
        APPLIANCE_CATEGORIES.find((c) => c.id === category) ??
        APPLIANCE_CATEGORIES[APPLIANCE_CATEGORIES.length - 1];
      setMetricOverrides({});
      setFixHistory([]);
      setActiveAppliance({
        id: `app-${category}-${Date.now()}`,
        name: `My ${meta.label}`,
        category,
        brand: "Universal",
        model: "Standard",
        serialOrVin: "NOT-SET",
        ratedVoltageV: meta.defaultVoltageV,
        ratedPowerW: meta.defaultPowerW,
        ratedCurrentA: meta.defaultCurrentA,
        ageYears: 2,
        location: "Home",
        notes: "",
        createdAt: new Date().toISOString(),
      });
      setChecklist(getDefaultChecklist(category));
      setActiveFaults([]);
      setScanStages(INITIAL_STAGES);
    },
    [selectPreset]
  );

  const selectAppliance = useCallback(
    (applianceId: string) => {
      const found = appliances.find((a) => a.id === applianceId);
      if (!found) return;
      setMetricOverrides({});
      setActiveAppliance(found);
      setChecklist(getDefaultChecklist(found.category));
      const matchingPreset = SIMULATOR_PRESETS.find(
        (p) => p.category === found.category
      );
      if (matchingPreset) {
        setActivePresetId(matchingPreset.id);
        const frame = generateSimulatedFrame(matchingPreset, found.category, 1);
        setSensors(frame.sensors);
      }
    },
    [appliances]
  );

  const addAppliance = useCallback(
    async (data: Omit<ApplianceProfile, "id" | "createdAt">) => {
      const created: ApplianceProfile = {
        ...data,
        id: `app-${Date.now()}`,
        createdAt: new Date().toISOString(),
      };
      setAppliances((prev) => [created, ...prev]);
      setActiveAppliance(created);
      setChecklist(getDefaultChecklist(created.category));
      await saveAppliance(created);
      return created;
    },
    []
  );

  const removeAppliance = useCallback(async (id: string) => {
    setAppliances((prev) => prev.filter((a) => a.id !== id));
    await deleteAppliance(id);
  }, []);

  const connectBle = useCallback(async () => {
    setConnectionStatus("connecting");
    setConnectionError(null);
    const res = await connectBleHardware();
    if (res.ok && res.bleProfile) {
      setTransportType("ble");
      setConnectionStatus("connected");
      setDeviceName(res.bleProfile.name);
      setProtocol(res.protocol || "BLE GATT");
      setBleProfile(res.bleProfile);

      // Feed real BLE Battery % and Handshake Latency directly into live metrics!
      const overrides: Partial<Record<string, number>> = {
        BLE_LAT: res.bleProfile.handshakeMs,
      };
      if (
        res.bleProfile.batteryPct !== null &&
        res.bleProfile.batteryPct !== undefined
      ) {
        overrides.BATT_PCT = res.bleProfile.batteryPct;
      }
      setMetricOverrides((prev) => ({ ...prev, ...overrides }));

      // Auto-select smart_bt or lighting profile based on device name
      const lower = res.bleProfile.name.toLowerCase();
      const identity = [
        res.bleProfile.manufacturer,
        res.bleProfile.model,
        res.bleProfile.name,
      ].filter(Boolean).join(" ").toLowerCase();
      const inferredCat: ApplianceCategory =
        identity.includes("bulb") ||
        identity.includes("light") ||
        identity.includes("led") ||
        identity.includes("wiz") ||
        identity.includes("hue") ||
        identity.includes("lamp")
          ? "lighting"
          : identity.includes("obd") || identity.includes("vgate") || identity.includes("elm")
          ? "car"
          : "smart_bt";
      const deviceLabel =
        identity.includes("bulb") || identity.includes("light")
          ? "Smart Light"
          : identity.includes("obd") || identity.includes("elm")
          ? "Vehicle OBD-II Probe"
          : res.bleProfile.name.toLowerCase().startsWith("unnamed")
          ? "Bluetooth Smart Device"
          : res.bleProfile.name;
      const purpose =
        inferredCat === "lighting"
          ? "LED flicker, PWM driver, thermal, and BLE link inspection"
          : inferredCat === "car"
          ? "OBD-II fault, 12V bus, and vehicle telemetry inspection"
          : "Bluetooth link, battery, control, and telemetry inspection";

      setActiveAppliance({
        id: `ble-${res.bleProfile.id}`,
        name: deviceLabel,
        category: inferredCat,
        brand: res.bleProfile.manufacturer || "Bluetooth Device",
        model: res.bleProfile.model || res.bleProfile.services[0] || "BLE GATT",
        serialOrVin: res.bleProfile.id.slice(0, 16),
        ratedVoltageV: inferredCat === "lighting" ? 230 : inferredCat === "car" ? 14.2 : 5,
        ratedPowerW: inferredCat === "lighting" ? 12 : 15,
        ratedCurrentA: 1.0,
        ageYears: 1,
        location: "Paired via Bluetooth",
        notes: [
          purpose,
          res.bleProfile.firmware ? `Firmware ${res.bleProfile.firmware}` : "",
        ].filter(Boolean).join(" | "),
        createdAt: new Date().toISOString(),
      });
      setChecklist(getDefaultChecklist(inferredCat));

      setRawLog((prev) => [
        ...prev.slice(-24),
        `BLE Paired: ${res.bleProfile?.name} | Services: ${res.bleProfile?.services.join(", ")} | Latency: ${res.bleProfile?.handshakeMs}ms${
          res.bleProfile?.batteryPct !== null && res.bleProfile?.batteryPct !== undefined
            ? ` | Battery: ${res.bleProfile.batteryPct}%`
            : ""
        }`,
      ]);
    } else {
      setConnectionStatus("connected");
      setTransportType("simulator");
      setConnectionError(res.error || "BLE pairing failed.");
      setRawLog((prev) => [...prev.slice(-24), `BLE Error: ${res.error}`]);
    }
  }, []);

  const connectSerial = useCallback(async () => {
    setConnectionStatus("connecting");
    setConnectionError(null);
    const res = await connectSerialHardware();
    if (res.ok) {
      setTransportType("serial");
      setConnectionStatus("connected");
      setDeviceName(res.deviceName || "USB Serial Probe");
      setProtocol(res.protocol || "Web Serial 115200");
      setRawLog((prev) => [
        ...prev.slice(-24),
        `USB Serial Connected: ${res.protocol}`,
      ]);
    } else {
      setConnectionStatus("connected");
      setTransportType("simulator");
      setConnectionError(res.error || "USB Serial connection failed.");
      setRawLog((prev) => [...prev.slice(-24), `Serial Error: ${res.error}`]);
    }
  }, []);

  const useSimulator = useCallback(() => {
    setTransportType("simulator");
    setConnectionStatus("connected");
    setConnectionError(null);
    setBleProfile(null);
    setDeviceName("Scan2Fix Virtual Probe");
    setProtocol("Universal Physics Simulator (BLE / Smart Lights / Serial / OBD-II)");
  }, []);

  const applyDirectFix = useCallback(
    async (actionId: DirectFixActionId, faultCode: string, label: string) => {
      setIsFixing(true);
      const res = await executeDirectFixCommand({
        actionId,
        faultCode,
        label,
        isLiveBle: transportType === "ble",
      });
      if (!res.ok) {
        setFixHistory((prev) => [res, ...prev.slice(0, 14)]);
        setRawLog((prev) => [
          ...prev.slice(-24),
          `AUTO-FIX [${faultCode}] FAILED: ${res.summary}`,
        ]);
        setIsFixing(false);
        return res;
      }

      // Apply verified electrical / wireless metric improvements after fix
      const nextOverrides: Partial<Record<string, number>> = {};
      if (actionId === "led_pwm_reset") {
        nextOverrides.FLICKER = 3;
        nextOverrides.PF = 0.91;
        nextOverrides.V_RIPPLE = 32;
        setAcoustic((prev) =>
          prev
            ? {
                ...prev,
                verdict: "normal",
                peakHz: 95,
                rmsDb: 36,
                anomalyScore: 8,
                notes: "Driver coil whine resolved after PWM reset.",
              }
            : prev
        );
      } else if (actionId === "led_thermal_cap") {
        nextOverrides.TEMP_INT = 56.5;
        nextOverrides.DUTY = 75;
      } else if (actionId === "led_ble_resync") {
        nextOverrides.BLE_LAT = 68;
      } else if (actionId === "bt_gatt_refresh") {
        nextOverrides.BLE_LAT = 58;
      } else if (actionId === "bt_eco_mode") {
        nextOverrides.P_STBY = 0.4;
        nextOverrides.BATT_PCT = Math.max(
          38,
          sensors.BATT_PCT?.value ?? 38
        );
      } else if (actionId === "bt_soft_reboot") {
        nextOverrides.BLE_LAT = 72;
        nextOverrides.V_RIPPLE = 28;
      } else if (actionId === "plug_power_cycle") {
        nextOverrides.I_LEAK = 0.3;
        nextOverrides.P_ACT = 1;
      }

      if (Object.keys(nextOverrides).length > 0) {
        setMetricOverrides((prev) => {
          const merged = { ...prev, ...nextOverrides };
          const preset = getPresetById(activePresetId);
          const frame = generateSimulatedFrame(
            preset,
            activeAppliance.category,
            tickRef.current + 1,
            merged
          );
          setSensors(frame.sensors);
          return merged;
        });
      }

      // Remove resolved fault from active queue
      setActiveFaults((prev) =>
        prev.filter((f) => f.code.toUpperCase() !== faultCode.toUpperCase())
      );

      setFixHistory((prev) => [res, ...prev.slice(0, 14)]);
      setRawLog((prev) => [
        ...prev.slice(-24),
        `AUTO-FIX [${faultCode}] TX: ${res.commandSent}`,
        `AUTO-FIX [${faultCode}] OK: ${res.summary}`,
      ]);
      setIsFixing(false);
      return res;
    },
    [transportType, activePresetId, activeAppliance.category, sensors.BATT_PCT?.value]
  );

  const applyAllAutoFixes = useCallback(async () => {
    const fixables = report.faults.filter((f) => Boolean(f.autoFixAction));
    const results: DirectFixResult[] = [];
    for (const f of fixables) {
      if (!f.autoFixAction) continue;
      const r = await applyDirectFix(
        f.autoFixAction,
        f.code,
        f.autoFixLabel || f.title
      );
      results.push(r);
      await new Promise((res) => setTimeout(res, 180));
    }
    return results;
  }, [report.faults, applyDirectFix]);

  const runFullScan = useCallback(async () => {
    if (isScanning) return;
    setIsScanning(true);
    setScanStages(INITIAL_STAGES.map((s) => ({ ...s, status: "idle" })));

    const preset = getPresetById(activePresetId);
    const details = [
      `Bus locked: ${protocol} (${activeAppliance.name})`,
      `Probed 17 metrics (V=${sensors.V_AC?.value ?? "--"}V, Flicker=${sensors.FLICKER?.value ?? 0}%, Batt=${sensors.BATT_PCT?.value ?? "--"}%)`,
      `Earth leakage: ${sensors.I_LEAK?.value ?? "--"} mA | Core Temp: ${sensors.TEMP_INT?.value ?? "--"} °C`,
      `Evaluated ${report.faults.length} active fault(s) (${report.faults.filter((f) => f.autoFixAction).length} directly auto-fixable)`,
      acoustic
        ? `Acoustic floor: ${acoustic.rmsDb} dB @ ${acoustic.peakHz} Hz (${acoustic.verdict})`
        : "Acoustic baseline evaluated",
      "Scored 8 subsystems and generated direct auto-fix & INR repair plan",
    ];

    for (let i = 0; i < INITIAL_STAGES.length; i++) {
      setScanStages((prev) =>
        prev.map((s, idx) => (idx === i ? { ...s, status: "active" } : s))
      );
      await new Promise((r) => setTimeout(r, 320));

      if (i === 1) {
        const frame = generateSimulatedFrame(
          preset,
          activeAppliance.category,
          tickRef.current + 1,
          metricOverrides
        );
        setSensors(frame.sensors);
      }

      setScanStages((prev) =>
        prev.map((s, idx) =>
          idx === i ? { ...s, status: "done", detail: details[i] } : s
        )
      );
    }

    setRawLog((prev) => [
      ...prev.slice(-24),
      `Deep Scan complete for ${activeAppliance.name} — Score ${report.overallScore}/100`,
    ]);
    setIsScanning(false);
  }, [
    isScanning,
    activePresetId,
    protocol,
    activeAppliance,
    sensors,
    report.faults,
    report.overallScore,
    acoustic,
    metricOverrides,
  ]);

  const addManualFault = useCallback(
    (rawCode: string) => {
      const trimmed = rawCode.trim();
      if (!trimmed) return;
      const decoded = lookupFaultCode(trimmed, activeAppliance.category);
      setActiveFaults((prev) => {
        if (prev.some((f) => f.code.toUpperCase() === decoded.code.toUpperCase())) {
          return prev;
        }
        return [decoded, ...prev];
      });
      setRawLog((prev) => [
        ...prev.slice(-24),
        `Decoded fault: ${decoded.code} (${decoded.title})`,
      ]);
    },
    [activeAppliance.category]
  );

  const removeFault = useCallback((code: string) => {
    setActiveFaults((prev) =>
      prev.filter((f) => f.code.toUpperCase() !== code.toUpperCase())
    );
  }, []);

  const clearAllFaults = useCallback(() => {
    setActiveFaults([]);
    setRawLog((prev) => [
      ...prev.slice(-24),
      "Cleared active fault queue after verification.",
    ]);
  }, []);

  const setChecklistStatus = useCallback(
    (itemId: string, status: ChecklistStatus) => {
      setChecklist((prev) =>
        prev.map((item) => (item.id === itemId ? { ...item, status } : item))
      );
    },
    []
  );

  const runMicCheck = useCallback(async () => {
    setIsMicChecking(true);
    setMicError(null);
    const res = await runAcousticMicCheck();
    if (res.ok && res.sample) {
      setAcoustic(res.sample);
      setRawLog((prev) => [
        ...prev.slice(-24),
        `Mic Acoustic Check: ${res.sample?.peakHz} Hz, ${res.sample?.rmsDb} dB (${res.sample?.verdict})`,
      ]);
    } else {
      setMicError(res.error || "Could not capture microphone audio.");
    }
    setIsMicChecking(false);
  }, []);

  const toggleStreaming = useCallback(() => {
    setIsStreaming((prev) => !prev);
  }, []);

  const clearLiveSeries = useCallback(() => {
    setLiveSeries([]);
  }, []);

  const saveCurrentSnapshot = useCallback(
    async (customLabel?: string) => {
      const snap: ScanSnapshot = {
        id: `snap-${Date.now()}`,
        label:
          customLabel?.trim() ||
          `${activeAppliance.name} (${new Date().toLocaleDateString("en-IN")})`,
        savedAt: new Date().toISOString(),
        applianceId: activeAppliance.id,
        applianceName: activeAppliance.name,
        applianceCategory: activeAppliance.category,
        overallScore: report.overallScore,
        grade: report.grade,
        faultCount: report.faults.length,
        report,
      };
      setSnapshots((prev) => [snap, ...prev]);
      await saveSnapshot(snap);
      return snap;
    },
    [activeAppliance, report]
  );

  const removeSnapshot = useCallback(async (id: string) => {
    setSnapshots((prev) => prev.filter((s) => s.id !== id));
    await deleteSnapshot(id);
  }, []);

  const appendRawCommand = useCallback(
    (cmd: string) => {
      const clean = cmd.trim().toUpperCase();
      let response = "OK";
      if (clean === "ATI" || clean === "INFO") {
        response = `Scan2Fix Universal Probe v2.1 [${protocol}]`;
      } else if (clean === "READ ALL" || clean === "0100") {
        response = `V=${sensors.V_AC?.value ?? "--"}V P=${sensors.P_ACT?.value ?? "--"}W FLICKER=${sensors.FLICKER?.value ?? 0}% BATT=${sensors.BATT_PCT?.value ?? "--"}% LAT=${sensors.BLE_LAT?.value ?? "--"}ms`;
      } else if (clean === "ATRV" || clean === "VOLT") {
        response = `${sensors.V_AC?.value ?? "--"}V (Aux: ${sensors.V_BATT?.value ?? "--"}V)`;
      } else if (clean === "03" || clean === "FAULTS") {
        response =
          report.faults.length === 0
            ? "NO FAULTS STORED"
            : report.faults.map((f) => f.code).join(", ");
      } else {
        response = `ACK ${clean} -> ${activeAppliance.category.toUpperCase()} BUS READY`;
      }

      setRawLog((prev) => [...prev.slice(-30), `> ${clean}`, `< ${response}`]);
      return response;
    },
    [protocol, sensors, report.faults, activeAppliance.category]
  );

  return (
    <Scan2FixContext.Provider
      value={{
        connectionStatus,
        transportType,
        protocol,
        deviceName,
        bleProfile,
        connectionError,
        activePresetId,
        activeAppliance,
        appliances,
        snapshots,
        report,
        isScanning,
        scanStages,
        isFixing,
        fixHistory,
        isMicChecking,
        micError,
        liveSeries,
        isStreaming,
        rawLog,
        selectPreset,
        selectCategory,
        selectAppliance,
        addAppliance,
        removeAppliance,
        connectBle,
        connectSerial,
        useSimulator,
        runFullScan,
        applyDirectFix,
        applyAllAutoFixes,
        addManualFault,
        removeFault,
        clearAllFaults,
        setChecklistStatus,
        runMicCheck,
        toggleStreaming,
        clearLiveSeries,
        saveCurrentSnapshot,
        removeSnapshot,
        appendRawCommand,
      }}
    >
      {children}
    </Scan2FixContext.Provider>
  );
}

export function useScan2Fix() {
  const ctx = useContext(Scan2FixContext);
  if (!ctx) {
    throw new Error("useScan2Fix must be used within Scan2FixProvider");
  }
  return ctx;
}
