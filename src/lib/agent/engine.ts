import { AgentAssessmentContext, AgentChatRequest, AgentResponseSchema } from "./types";
import { deterministicAgentResponse } from "./prompts";

export function assessmentContextFromReport(report: {
  applianceName: string;
  applianceCategory: string;
  brand?: string;
  model?: string;
  overallScore: number;
  verdict: string;
  faults: Array<{
    code: string;
    title: string;
    severity: "critical" | "high" | "medium" | "low";
    probableCauses?: string[];
    safetyWarning?: string;
  }>;
  repairs: Array<{
    title: string;
    severity: "critical" | "high" | "medium" | "low";
    steps?: string[];
  }>;
}): AgentAssessmentContext {
  const safetyAlerts = report.faults
    .map((fault) => fault.safetyWarning)
    .filter((warning): warning is string => Boolean(warning));

  return {
    applianceName: report.applianceName,
    category: report.applianceCategory,
    brand: report.brand,
    model: report.model,
    overallScore: report.overallScore,
    verdict: report.verdict,
    faults: report.faults.map((fault) => ({
      code: fault.code,
      title: fault.title,
      severity: fault.severity,
      probableCauses: fault.probableCauses ?? [],
      safetyWarning: fault.safetyWarning,
    })),
    repairs: report.repairs.map((repair) => ({
      title: repair.title,
      severity: repair.severity,
      steps: repair.steps ?? [],
    })),
    safetyAlerts,
  };
}

export function runAgentEngine(request: AgentChatRequest) {
  const result = deterministicAgentResponse(request.assessment, request.message);
  return AgentResponseSchema.parse(result);
}
