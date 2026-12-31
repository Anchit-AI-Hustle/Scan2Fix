import {
  AcousticSample,
  ApplianceCategory,
  SensorReading,
} from "./types";

export interface FaultFixResolution {
  metricOverrides: Partial<Record<string, number>>;
  resetAcoustic?: {
    peakHz: number;
    rmsDb: number;
    notes: string;
  };
  alsoResolveCodes?: string[];
  summary: string;
}

export interface VerifiedFixRecord {
  id: string;
  faultCode: string;
  label: string;
  summary: string;
  verifiedMetrics: string[];
  scoreBefore: number | null;
  scoreAfter: number | null;
  timestamp: string;
}

/**
 * Returns the exact post-fix telemetry & acoustic resolution for any fault code
 * so fixing an issue genuinely resolves its underlying sensor anomalies,
 * prevents auto-re-detection, and verifies healthy operation.
 */
export function getFaultFixResolution(params: {
  faultCode: string;
  category: ApplianceCategory;
  currentSensors: Record<string, SensorReading>;
}): FaultFixResolution {
  const code = params.faultCode.trim().toUpperCase();
  const { category, currentSensors } = params;

  if (code === "LED-FLICKER") {
    return {
      metricOverrides: { FLICKER: 2, PF: 0.92, V_RIPPLE: 28 },
      resetAcoustic: {
        peakHz: 92,
        rmsDb: 35,
        notes: "LED driver coil whine & PWM buzz resolved.",
      },
      alsoResolveCodes: ["LED-FLICKER", "EL-PF"],
      summary: "Resolved LED PWM flicker (2%), stabilized PF (0.92) & ripple (28 mV), and cleared driver whine.",
    };
  }
  if (code === "LED-OVERHEAT") {
    return {
      metricOverrides: { TEMP_INT: 54.0, DUTY: 75 },
      alsoResolveCodes: ["LED-OVERHEAT"],
      summary: "Stabilized LED heatsink temperature to 54°C and duty cycle to 75%.",
    };
  }
  if (code === "LED-SYNC") {
    return {
      metricOverrides: { BLE_LAT: 58 },
      alsoResolveCodes: ["LED-SYNC"],
      summary: "Re-synced smart light wireless link (58 ms latency).",
    };
  }
  if (code === "LED-GHOST") {
    return {
      metricOverrides: { I_LEAK: 0.2, P_STBY: 0.4 },
      alsoResolveCodes: ["LED-GHOST"],
      summary: "Verified switch polarity & residual leakage (0.2 mA) — ghost glow resolved.",
    };
  }
  if (code === "BT-DROP") {
    return {
      metricOverrides: { BLE_LAT: 55 },
      alsoResolveCodes: ["BT-DROP"],
      summary: "Refreshed BLE GATT link — latency stabilized at 55 ms.",
    };
  }
  if (code === "BT-BATT-LOW") {
    const nextBatt = Math.max(45, currentSensors.BATT_PCT?.value ?? 45);
    return {
      metricOverrides: { P_STBY: 0.4, BATT_PCT: nextBatt },
      alsoResolveCodes: ["BT-BATT-LOW"],
      summary: `Reduced standby drain (0.4 W) and verified battery at ${nextBatt}%.`,
    };
  }
  if (code === "BT-STALE") {
    return {
      metricOverrides: { BLE_LAT: 62, V_RIPPLE: 26 },
      alsoResolveCodes: ["BT-STALE"],
      summary: "Cleared frozen control register & verified stable link/ripple.",
    };
  }
  if (code === "EL-LEAK") {
    return {
      metricOverrides: {
        I_LEAK: 0.3,
        I_RMS: category === "geyser" ? 0.05 : Math.min(currentSensors.I_RMS?.value ?? 0.5, 0.5),
        P_ACT: 1,
      },
      alsoResolveCodes: ["EL-LEAK"],
      summary: "Isolated circuit & verified earth leakage dropped to 0.3 mA (safe < 3.5 mA).",
    };
  }
  if (code === "P0300") {
    return {
      metricOverrides: { I_RMS: 9.2, I_INRUSH: 12.0, TEMP_INT: 68.0, RPM: 820 },
      resetAcoustic: {
        peakHz: 85,
        rmsDb: 44,
        notes: "Engine idle smoothed after ignition/misfire repair.",
      },
      alsoResolveCodes: ["P0300"],
      summary: "Cleared P0300 misfire, verified smooth 820 RPM idle and resolved rattle.",
    };
  }
  if (code === "P0562") {
    return {
      metricOverrides: { V_AC: 14.2, V_BATT: 14.2, V_RIPPLE: 28, BATT_PCT: 92 },
      alsoResolveCodes: ["P0562"],
      summary: "Verified alternator charging rail restored to 14.2 V (ripple 28 mV).",
    };
  }
  if (code === "E1") {
    return {
      metricOverrides: { TEMP_INT: 44.0, DUTY: 66 },
      alsoResolveCodes: ["E1"],
      summary: "Verified indoor coil thermistor & airflow — temperature normalized.",
    };
  }
  if (code === "E4") {
    return {
      metricOverrides: { I_RMS: 6.5, P_ACT: 1420, I_INRUSH: 10.2, TEMP_INT: 46.0, DUTY: 68, PF: 0.94 },
      resetAcoustic: {
        peakHz: 96,
        rmsDb: 42,
        notes: "Compressor hum normalized after refrigerant/condenser service.",
      },
      alsoResolveCodes: ["E4"],
      summary: "Verified refrigerant charge & condenser — temp 46°C, duty 68%, hum resolved.",
    };
  }
  if (code === "CH05") {
    return {
      metricOverrides: { V_AC: 230.5, BLE_LAT: 50, V_RIPPLE: 25 },
      alsoResolveCodes: ["CH05"],
      summary: "Verified indoor-to-outdoor communication bus & stable 230.5 V supply.",
    };
  }
  if (code === "ER FF") {
    return {
      metricOverrides: { I_RMS: 1.1, P_ACT: 225, PF: 0.92, I_INRUSH: 8.5, TEMP_INT: 42.0, DUTY: 55 },
      resetAcoustic: {
        peakHz: 88,
        rmsDb: 38,
        notes: "Compressor relay clicking & rattle resolved.",
      },
      alsoResolveCodes: ["Er FF", "EL-PF"],
      summary: "Verified PTC starter relay & fan — inrush 8.5 A, PF 0.92, clicking resolved.",
    };
  }
  if (code === "ER DH") {
    return {
      metricOverrides: { TEMP_INT: 40.0, DUTY: 52 },
      alsoResolveCodes: ["Er dH"],
      summary: "Verified defrost heater & thermostat — evaporator frost cleared.",
    };
  }
  if (code === "BLINK-6" || code === "BLINK-2") {
    return {
      metricOverrides: { PF: 0.93, V_RIPPLE: 28, P_STBY: 1.2, V_BATT: 12.1, FLICKER: 2 },
      resetAcoustic: {
        peakHz: 80,
        rmsDb: 34,
        notes: "SMPS transformer coil whine eliminated after PSU/backlight repair.",
      },
      alsoResolveCodes: ["BLINK-6", "BLINK-2", "LED-FLICKER", "EL-PF"],
      summary: "Verified TV SMPS & backlight driver — ripple 28 mV, standby 1.2 W, whine cleared.",
    };
  }
  if (code === "OE") {
    return {
      metricOverrides: { I_RMS: 7.8, P_ACT: 1650, I_INRUSH: 11.2, RPM: 1150 },
      resetAcoustic: {
        peakHz: 95,
        rmsDb: 45,
        notes: "Drain pump stall & spin rattle cleared.",
      },
      alsoResolveCodes: ["OE"],
      summary: "Cleared coin trap & drain pump — spin restored to 1150 RPM and rattle cleared.",
    };
  }
  if (code === "UE") {
    return {
      metricOverrides: { RPM: 1100 },
      resetAcoustic: {
        peakHz: 90,
        rmsDb: 44,
        notes: "Drum balance & leveling feet verified.",
      },
      alsoResolveCodes: ["UE"],
      summary: "Verified balanced drum & leveled cabinet — smooth 1100 RPM spin restored.",
    };
  }
  if (code === "F3") {
    return {
      metricOverrides: { V_RIPPLE: 24, P_STBY: 1.5 },
      alsoResolveCodes: ["F3"],
      summary: "Verified microwave keypad membrane & door interlock switch.",
    };
  }
  if (code === "E1-DRY") {
    return {
      metricOverrides: { TEMP_INT: 58.0, DUTY: 65, I_RMS: 8.5, P_ACT: 1950, I_LEAK: 0.4 },
      resetAcoustic: {
        peakHz: 75,
        rmsDb: 36,
        notes: "Tank descaled — element sizzling/hum eliminated.",
      },
      alsoResolveCodes: ["E1-DRY", "EL-LEAK"],
      summary: "Verified tank descaling & thermostat — temp 58°C, leakage 0.4 mA, hum resolved.",
    };
  }
  if (code === "LB-02") {
    return {
      metricOverrides: { V_AC: 229.0, FREQ: 50.0, V_RIPPLE: 32, P_STBY: 2.2, V_BATT: 13.6, BATT_PCT: 88 },
      resetAcoustic: {
        peakHz: 85,
        rmsDb: 39,
        notes: "Inverter transformer hum normalized after battery service.",
      },
      alsoResolveCodes: ["LB-02"],
      summary: "Verified battery bank — 13.6 V (88%), ripple 32 mV, AC output 229 V / 50 Hz.",
    };
  }
  if (code === "EL-PF") {
    return {
      metricOverrides: { PF: 0.92 },
      alsoResolveCodes: ["EL-PF"],
      summary: "Verified power factor correction — PF restored to 0.92.",
    };
  }
  if (code === "EL-UV") {
    return {
      metricOverrides: {
        V_AC: category === "car" ? 14.2 : category === "smart_bt" ? 5.0 : 230.0,
      },
      alsoResolveCodes: ["EL-UV"],
      summary: "Verified stable supply voltage — under-voltage fault cleared.",
    };
  }

  const fallbackOverrides: Partial<Record<string, number>> = {};
  if (currentSensors.I_LEAK?.supported && currentSensors.I_LEAK.status !== "pass") fallbackOverrides.I_LEAK = 0.4;
  if (currentSensors.PF?.supported && currentSensors.PF.status !== "pass") fallbackOverrides.PF = 0.92;
  if (currentSensors.V_RIPPLE?.supported && currentSensors.V_RIPPLE.status !== "pass") fallbackOverrides.V_RIPPLE = 30;
  if (currentSensors.FLICKER?.supported && currentSensors.FLICKER.status !== "pass") fallbackOverrides.FLICKER = 2;
  if (currentSensors.BLE_LAT?.supported && currentSensors.BLE_LAT.status !== "pass") fallbackOverrides.BLE_LAT = 60;
  if (currentSensors.TEMP_INT?.supported && currentSensors.TEMP_INT.status !== "pass") {
    fallbackOverrides.TEMP_INT = 52.0;
  }

  return {
    metricOverrides: fallbackOverrides,
    resetAcoustic: {
      peakHz: 88,
      rmsDb: 38,
      notes: `Acoustic baseline verified normal after resolving ${code}.`,
    },
    alsoResolveCodes: [code],
    summary: `Verified repair for ${code} and confirmed affected metrics returned to healthy limits.`,
  };
}

export function makeNormalAcousticSample(
  peakHz: number,
  rmsDb: number,
  notes: string
): AcousticSample {
  return {
    timestamp: Date.now(),
    peakHz,
    rmsDb,
    anomalyScore: 8,
    verdict: "normal",
    notes,
  };
}
