import {
  FAULT_CODE_DATABASE,
  SUBSYSTEM_DEFINITIONS,
  TELEMETRY_METRICS,
} from "./catalog";
import {
  AcousticSample,
  ApplianceCategory,
  ChecklistItem,
  DiagnosticReport,
  FaultCode,
  MetricStatus,
  RepairItem,
  SensorReading,
  SubsystemScore,
  TelemetryMetricDef,
  TransportType,
} from "./types";

export function evaluateMetricStatus(
  def: TelemetryMetricDef,
  value: number | null,
  category: ApplianceCategory
): MetricStatus {
  if (value === null || Number.isNaN(value)) return "unsupported";

  // Cars use 12V-14.6V DC on V_AC
  if (category === "car" && def.id === "V_AC") {
    if (value >= 13.2 && value <= 14.6) return "pass";
    if (value >= 12.2 && value <= 15.0) return "warn";
    return "fail";
  }

  // Smart / Bluetooth devices often run on 5V USB or 3.7V-12V DC
  if (category === "smart_bt" && def.id === "V_AC" && value <= 24) {
    if (value >= 4.7 && value <= 5.3) return "pass";
    if (value >= 11.5 && value <= 12.6) return "pass";
    if (value >= 3.5 && value <= 14.0) return "warn";
    return "fail";
  }

  // Non-motor appliances have RPM = 0 normally
  if (
    (category === "tv" ||
      category === "geyser" ||
      category === "lighting" ||
      category === "smart_bt") &&
    def.id === "RPM" &&
    value === 0
  ) {
    return "pass";
  }

  if (value >= def.normalMin && value <= def.normalMax) return "pass";
  if (value >= def.warnMin && value <= def.warnMax) return "warn";
  return "fail";
}

export function getGradeFromScore(score: number): DiagnosticReport["grade"] {
  if (score >= 93) return "A+";
  if (score >= 85) return "A";
  if (score >= 74) return "B";
  if (score >= 60) return "C";
  if (score >= 45) return "D";
  return "F";
}

export function formatInrRange(range: [number, number]): string {
  if (range[0] === 0 && range[1] === 0) return "₹0 (Direct Auto-Fix)";
  const fmt = (n: number) => `₹${n.toLocaleString("en-IN")}`;
  return `${fmt(range[0])} – ${fmt(range[1])}`;
}

export function lookupFaultCode(
  rawCode: string,
  category: ApplianceCategory
): FaultCode {
  const normalized = rawCode.trim().toUpperCase();
  const exact = FAULT_CODE_DATABASE.find(
    (f) =>
      f.code.toUpperCase() === normalized &&
      (f.applianceCategory === category || f.applianceCategory === "universal")
  );
  if (exact) return exact;

  const anyCat = FAULT_CODE_DATABASE.find(
    (f) => f.code.toUpperCase() === normalized
  );
  if (anyCat) return anyCat;

  return {
    code: normalized || "CUSTOM",
    source: "manual",
    applianceCategory: category,
    brands: ["Manufacturer Specific"],
    title: `Unlisted Fault Code (${normalized || "CUSTOM"})`,
    severity: "medium",
    subsystemId: "control",
    symptoms: "Reported by appliance display, indicator LEDs, or user inspection.",
    probableCauses: [
      "Sensor out-of-range reading or loose wire harness",
      "Control board protection trip from voltage fluctuation",
      "Component wear specific to this model",
    ],
    diySteps: [
      "Power-cycle the device at the wall switch for 5 minutes and observe if the code returns.",
      "Check the service label on the rear/inside panel for this exact code.",
      "Run a live power & earth-leakage telemetry scan to rule out supply issues.",
    ],
    safetyWarning: "Disconnect mains power before inspecting internal connectors.",
    estimatedCostInr: [600, 3000],
  };
}

export function computeDiagnosticReport(params: {
  applianceId: string;
  applianceName: string;
  applianceCategory: ApplianceCategory;
  transportUsed: TransportType;
  protocol: string;
  sensors: Record<string, SensorReading>;
  activeFaults: FaultCode[];
  checklist: ChecklistItem[];
  acoustic: AcousticSample | null;
}): DiagnosticReport {
  const {
    applianceId,
    applianceName,
    applianceCategory,
    transportUsed,
    protocol,
    sensors,
    activeFaults,
    checklist,
    acoustic,
  } = params;

  const mergedFaults: FaultCode[] = [...activeFaults];
  const hasCode = (c: string) =>
    mergedFaults.some((f) => f.code.toUpperCase() === c.toUpperCase());

  // Auto-detect universal electrical, smart lighting, and BLE telemetry anomalies
  const leak = sensors["I_LEAK"]?.value;
  if (leak !== null && leak !== undefined && leak > 10 && !hasCode("EL-LEAK")) {
    mergedFaults.push(lookupFaultCode("EL-LEAK", applianceCategory));
  }
  const pf = sensors["PF"]?.value;
  if (pf !== null && pf !== undefined && pf < 0.72 && !hasCode("EL-PF")) {
    mergedFaults.push(lookupFaultCode("EL-PF", applianceCategory));
  }
  const vac = sensors["V_AC"]?.value;
  if (
    applianceCategory !== "car" &&
    applianceCategory !== "smart_bt" &&
    vac !== null &&
    vac !== undefined &&
    vac < 198 &&
    !hasCode("EL-UV")
  ) {
    mergedFaults.push(lookupFaultCode("EL-UV", applianceCategory));
  }
  const flicker = sensors["FLICKER"]?.value;
  if (
    flicker !== null &&
    flicker !== undefined &&
    flicker > 18 &&
    !hasCode("LED-FLICKER")
  ) {
    mergedFaults.push(lookupFaultCode("LED-FLICKER", "lighting"));
  }
  const tempInt = sensors["TEMP_INT"]?.value;
  if (
    applianceCategory === "lighting" &&
    tempInt !== null &&
    tempInt !== undefined &&
    tempInt > 78 &&
    !hasCode("LED-OVERHEAT")
  ) {
    mergedFaults.push(lookupFaultCode("LED-OVERHEAT", "lighting"));
  }
  const bleLat = sensors["BLE_LAT"]?.value;
  if (
    bleLat !== null &&
    bleLat !== undefined &&
    bleLat > 650 &&
    !hasCode("BT-DROP")
  ) {
    mergedFaults.push(lookupFaultCode("BT-DROP", "smart_bt"));
  }
  const battPct = sensors["BATT_PCT"]?.value;
  if (
    battPct !== null &&
    battPct !== undefined &&
    battPct < 20 &&
    !hasCode("BT-BATT-LOW")
  ) {
    mergedFaults.push(lookupFaultCode("BT-BATT-LOW", "smart_bt"));
  }

  // Score all 8 subsystems (0 - 100)
  const subsystems: SubsystemScore[] = SUBSYSTEM_DEFINITIONS.map((sub) => {
    let score = 100;
    const deductions: string[] = [];

    TELEMETRY_METRICS.filter((m) => m.subsystemId === sub.id).forEach((m) => {
      const reading = sensors[m.id];
      if (!reading || !reading.supported) return;
      if (reading.status === "warn") {
        score -= 10;
        deductions.push(`${m.name}: ${reading.value} ${m.unit} (borderline)`);
      } else if (reading.status === "fail") {
        score -= 22;
        deductions.push(`${m.name}: ${reading.value} ${m.unit} (out of bounds)`);
      }
    });

    mergedFaults
      .filter((f) => f.subsystemId === sub.id)
      .forEach((f) => {
        const penalty =
          f.severity === "critical"
            ? 36
            : f.severity === "high"
            ? 22
            : f.severity === "medium"
            ? 14
            : 8;
        score -= penalty;
        deductions.push(`Fault ${f.code}: ${f.title}`);
      });

    // NEVER penalize "ok" or "unchecked" items
    checklist
      .filter((c) => c.subsystemId === sub.id && c.status === "issue")
      .forEach((c) => {
        score -= 18;
        deductions.push(`Inspection issue: ${c.label}`);
      });

    if (sub.id === "acoustic" && acoustic && acoustic.verdict !== "normal") {
      const penalty = acoustic.verdict === "rattle" ? 24 : 15;
      score -= penalty;
      deductions.push(
        `Acoustic ${acoustic.verdict.toUpperCase()} (${acoustic.peakHz} Hz, ${acoustic.rmsDb} dB)`
      );
    }

    score = Math.max(0, Math.min(100, Math.round(score)));
    const status: SubsystemScore["status"] =
      score >= 82 ? "optimal" : score >= 60 ? "attention" : "critical";

    const summary =
      deductions.length === 0
        ? "All probed sensors and checks are within healthy limits."
        : deductions[0];

    return {
      id: sub.id,
      name: sub.name,
      score,
      status,
      summary,
      deductions,
    };
  });

  const overallScore = Math.round(
    subsystems.reduce((acc, s) => acc + s.score, 0) / subsystems.length
  );
  const grade = getGradeFromScore(overallScore);

  const hasCriticalSafety = mergedFaults.some(
    (f) => f.severity === "critical" || f.subsystemId === "safety"
  );
  const autoFixableCount = mergedFaults.filter((f) => Boolean(f.autoFixAction)).length;

  const verdict = hasCriticalSafety
    ? "Safety Hazard Detected — Unplug / Isolate Immediately"
    : overallScore >= 85
    ? "Healthy Electrical, Smart & Mechanical Operation"
    : autoFixableCount > 0
    ? `${autoFixableCount} Issue(s) Auto-Fixable Directly — Review & Apply Fix`
    : overallScore >= 65
    ? "Service Recommended — Minor Efficiency or Wear Issues"
    : "Action Required — Active Faults Impacting Performance";

  const repairs: RepairItem[] = mergedFaults
    .map((f, idx) => {
      const sevWeight =
        f.severity === "critical"
          ? 100
          : f.severity === "high"
          ? 75
          : f.severity === "medium"
          ? 50
          : 25;
      return {
        id: `rep-${f.code}-${idx}`,
        code: f.code,
        title: f.title,
        subsystemId: f.subsystemId,
        severity: f.severity,
        estimatedCostInr: f.estimatedCostInr,
        diyPossible:
          Boolean(f.autoFixAction) ||
          (f.severity !== "critical" && f.estimatedCostInr[0] <= 1200),
        autoFixAction: f.autoFixAction,
        autoFixLabel: f.autoFixLabel,
        safetyWarning: f.safetyWarning,
        steps: f.diySteps,
        priorityScore: sevWeight + (f.autoFixAction ? 10 : 0),
      };
    })
    .sort((a, b) => b.priorityScore - a.priorityScore);

  checklist
    .filter((c) => c.status === "issue")
    .forEach((c) => {
      repairs.push({
        id: `rep-${c.id}`,
        code: "INSP",
        title: c.label,
        subsystemId: c.subsystemId,
        severity: c.subsystemId === "safety" ? "high" : "medium",
        estimatedCostInr: [300, 1500],
        diyPossible: true,
        safetyWarning:
          c.safetyNote || "Switch off mains supply before servicing.",
        steps: [c.hint],
        priorityScore: c.subsystemId === "safety" ? 80 : 45,
      });
    });

  const readinessChecks = [
    {
      id: "rd-mains",
      name: "Power / Supply Stability",
      supported: sensors["V_AC"]?.supported ?? false,
      complete: sensors["V_AC"]?.status === "pass",
      detail:
        sensors["V_AC"]?.value !== null && sensors["V_AC"]?.value !== undefined
          ? `${sensors["V_AC"].value} V`
          : "Not probed",
    },
    {
      id: "rd-earth",
      name: "Earth Leakage Safety (< 3.5 mA)",
      supported: sensors["I_LEAK"]?.supported ?? false,
      complete: sensors["I_LEAK"]?.status === "pass",
      detail:
        sensors["I_LEAK"]?.value !== null && sensors["I_LEAK"]?.value !== undefined
          ? `${sensors["I_LEAK"].value} mA`
          : "Not probed",
    },
    {
      id: "rd-flicker",
      name: "LED PWM Flicker & Driver Health",
      supported: sensors["FLICKER"]?.supported ?? false,
      complete: sensors["FLICKER"]?.status === "pass",
      detail:
        sensors["FLICKER"]?.value !== null &&
        sensors["FLICKER"]?.value !== undefined
          ? `${sensors["FLICKER"].value}% modulation`
          : "N/A",
    },
    {
      id: "rd-ble",
      name: "BLE / Wireless Link & Battery",
      supported: sensors["BLE_LAT"]?.supported ?? false,
      complete:
        sensors["BLE_LAT"]?.status === "pass" &&
        sensors["BATT_PCT"]?.status !== "fail",
      detail:
        sensors["BLE_LAT"]?.value !== null &&
        sensors["BLE_LAT"]?.value !== undefined
          ? `${sensors["BLE_LAT"].value} ms | ${sensors["BATT_PCT"]?.value ?? "--"}% batt`
          : "Not probed",
    },
    {
      id: "rd-thermal",
      name: "Thermal Operating Envelope",
      supported: sensors["TEMP_INT"]?.supported ?? false,
      complete: sensors["TEMP_INT"]?.status === "pass",
      detail:
        sensors["TEMP_INT"]?.value !== null &&
        sensors["TEMP_INT"]?.value !== undefined
          ? `${sensors["TEMP_INT"].value} °C`
          : "Not probed",
    },
    {
      id: "rd-checklist",
      name: "Physical Safety Checklist",
      supported: true,
      complete:
        checklist.some((c) => c.status === "ok") &&
        !checklist.some((c) => c.status === "issue"),
      detail: `${checklist.filter((c) => c.status === "ok").length}/${checklist.length} verified OK`,
    },
  ];

  return {
    id: `rpt-${Date.now()}`,
    timestamp: new Date().toISOString(),
    applianceId,
    applianceName,
    applianceCategory,
    transportUsed,
    protocol,
    overallScore,
    grade,
    verdict,
    sensors,
    faults: mergedFaults,
    subsystems,
    repairs,
    readiness: {
      alertActive: mergedFaults.length > 0 || hasCriticalSafety,
      checks: readinessChecks,
    },
    acoustic,
    checklist,
  };
}
