import { describe, expect, it } from "vitest";
import { getDefaultChecklist } from "./catalog";
import { computeDiagnosticReport, lookupFaultCode } from "./engine";
import {
  emptyTelemetryFrame,
  getPresetById,
  parseSerialTelemetryLine,
} from "../hardware/transport";

describe("measured diagnostics", () => {
  it("keeps all scores unassessed when no readings or inspection data exist", () => {
    const report = computeDiagnosticReport({
      applianceId: "test-light",
      applianceName: "Test light",
      applianceCategory: "lighting",
      transportUsed: "manual",
      protocol: "No device connected",
      sensors: emptyTelemetryFrame(),
      activeFaults: [],
      checklist: getDefaultChecklist("lighting"),
      acoustic: null,
    });

    expect(report.overallScore).toBeNull();
    expect(report.grade).toBe("N/A");
    expect(report.subsystems.every((subsystem) => subsystem.score === null)).toBe(true);
    expect(report.verdict).toContain("Not assessed");
  });

  it("parses numeric JSON-lines telemetry and leaves omitted fields unsupported", () => {
    const readings = parseSerialTelemetryLine(
      '{"V_AC":230,"I_RMS":0.42}',
      "lighting"
    );

    expect(readings?.V_AC).toMatchObject({ value: 230, supported: true, status: "pass" });
    expect(readings?.I_RMS).toMatchObject({ value: 0.42, supported: true });
    expect(readings?.TEMP_INT).toMatchObject({ value: null, supported: false });
  });

  it("rejects malformed or non-telemetry serial lines", () => {
    expect(parseSerialTelemetryLine("not-json", "lighting")).toBeNull();
    expect(parseSerialTelemetryLine("[]", "lighting")).toBeNull();
    expect(parseSerialTelemetryLine('{"V_AC":"230"}', "lighting")).toBeNull();
  });

  it("does not substitute another device scenario for an unknown preset", () => {
    expect(() => getPresetById("missing-scenario")).toThrow(
      "Unknown simulator preset: missing-scenario"
    );
  });

  it("keeps leakage and live-wiring repairs out of DIY instructions", () => {
    const leakage = lookupFaultCode("EL-LEAK", "custom");
    const ghostGlow = lookupFaultCode("LED-GHOST", "lighting");

    expect(leakage.safetyWarning).toContain("Do not touch the appliance");
    expect(leakage.diySteps.join(" ")).not.toMatch(/test the wall socket|socket tester/i);
    expect(ghostGlow.diySteps.join(" ")).toMatch(/licensed electrician/i);
    expect(ghostGlow.diySteps.join(" ")).not.toMatch(/install.*capacitor|neon tester/i);
  });

  it("resolves every reported fault and telemetry anomaly across all simulator presets", async () => {
    const { SIMULATOR_PRESETS } = await import("./catalog");
    const { getFaultFixResolution, makeNormalAcousticSample } = await import("./fixes");
    const { generateSimulatedFrame } = await import("../hardware/transport");

    for (const preset of SIMULATOR_PRESETS) {
      let overrides: Partial<Record<string, number>> = {};
      let frame = generateSimulatedFrame(preset, preset.category, 1, overrides);
      let faults = preset.faultCodes.map((c) => lookupFaultCode(c, preset.category));
      const checklist = getDefaultChecklist(preset.category);
      let acoustic = {
        timestamp: Date.now(),
        peakHz: preset.acousticPeakHz,
        rmsDb: preset.acousticRmsDb,
        anomalyScore: preset.acousticVerdict === "normal" ? 12 : 64,
        verdict: preset.acousticVerdict,
        notes: "initial",
      };

      const before = computeDiagnosticReport({
        applianceId: preset.id,
        applianceName: preset.defaultAppliance.name,
        applianceCategory: preset.category,
        transportUsed: "simulator",
        protocol: "sim",
        sensors: frame.sensors,
        activeFaults: faults,
        checklist,
        acoustic,
      });

      for (const f of before.faults) {
        const res = getFaultFixResolution({
          faultCode: f.code,
          category: preset.category,
          currentSensors: frame.sensors,
        });
        overrides = { ...overrides, ...res.metricOverrides };
        frame = generateSimulatedFrame(preset, preset.category, 2, overrides);
        if (res.resetAcoustic) {
          acoustic = makeNormalAcousticSample(
            res.resetAcoustic.peakHz,
            res.resetAcoustic.rmsDb,
            res.resetAcoustic.notes
          );
        }
        const rm = new Set(
          [f.code, ...(res.alsoResolveCodes ?? [])].map((c) => c.toUpperCase())
        );
        faults = faults.filter((x) => !rm.has(x.code.toUpperCase()));
      }

      // Verify on a later telemetry tick (tick=5) that faults never zombie back
      const laterFrame = generateSimulatedFrame(preset, preset.category, 5, overrides);
      const after = computeDiagnosticReport({
        applianceId: preset.id,
        applianceName: preset.defaultAppliance.name,
        applianceCategory: preset.category,
        transportUsed: "simulator",
        protocol: "sim",
        sensors: laterFrame.sensors,
        activeFaults: faults,
        checklist,
        acoustic,
      });

      expect(after.faults).toHaveLength(0);
      expect(after.repairs).toHaveLength(0);
      expect(after.acoustic?.verdict).toBe("normal");
      expect(after.overallScore).toBeGreaterThanOrEqual(95);
    }
  });
});
