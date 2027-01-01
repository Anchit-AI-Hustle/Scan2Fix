import { describe, expect, it } from "vitest";
import { fallbackPrompts, deterministicAgentResponse } from "./prompts";
import { runAgentEngine } from "./engine";
import { AgentChatRequestSchema, AgentResponseSchema } from "./types";

describe("agent prompt engine", () => {
  it("always returns 3 to 4 prompts", () => {
    expect(fallbackPrompts(null)).toHaveLength(4);
    expect(fallbackPrompts({
      applianceName: "Kitchen Lights",
      category: "lighting",
      overallScore: 48,
      verdict: "Safety Hazard",
      faults: [],
      repairs: [],
      safetyAlerts: [],
    })).toHaveLength(4);
  });

  it("returns a validated response for a lighting buzz question", () => {
    const assessment = {
      applianceName: "Kitchen Lights",
      category: "lighting",
      overallScore: 48,
      verdict: "Safety Hazard Detected",
      faults: [],
      repairs: [],
      safetyAlerts: [],
    };
    const result = deterministicAgentResponse(assessment, "Why are the lights making noise?");
    expect(result.text).toContain("Likely Causes");
    expect(result.suggestedPrompts.length).toBeGreaterThanOrEqual(3);
    expect(AgentResponseSchema.safeParse(result).success).toBe(true);
  });

  it("warns gas-leak users not to operate electrical switches", () => {
    const result = deterministicAgentResponse(null, "I smell gas in the kitchen");
    expect(result.text).toContain("do not operate electrical switches");
    expect(result.text).toContain("Leave the building");
    expect(result.text).not.toContain("breaker");
  });

  it("rejects malformed chat requests", () => {
    expect(AgentChatRequestSchema.safeParse({
      sessionId: "",
      message: "",
      mode: "chat",
      assessment: null,
    }).success).toBe(false);
  });

  it("injects active assessment context and preserves prompt fallback", () => {
    const request = AgentChatRequestSchema.parse({
      sessionId: "test",
      message: "What should I check?",
      mode: "chat",
      assessment: {
        applianceName: "Living Room AC",
        category: "ac",
        overallScore: 62,
        verdict: "Service Recommended",
        faults: [],
        repairs: [],
        safetyAlerts: [],
      },
      history: [],
    });
    const result = runAgentEngine(request);
    expect(result.text).toContain("Living Room AC");
    expect(result.suggestedPrompts.length).toBeGreaterThanOrEqual(3);
  });

  it("answers specific fault codes and non-lighting device symptoms accurately", () => {
    const e4 = deterministicAgentResponse(null, "What does fault E4 mean?");
    expect(e4.text).toContain("E4");
    expect(e4.text).toContain("Likely Causes");
    expect(e4.suggestedPrompts.length).toBeGreaterThanOrEqual(3);

    const fridge = deterministicAgentResponse(null, "Why is my fridge clicking every 10 minutes?");
    expect(fridge.text).toContain("PTC starter relay");
    expect(fridge.suggestedPrompts.length).toBeGreaterThanOrEqual(3);
  });
});
