import { z } from "zod";

export const AgentAssessmentContextSchema = z.object({
  applianceName: z.string().min(1).max(120),
  category: z.string().min(1).max(40),
  brand: z.string().max(80).optional(),
  model: z.string().max(80).optional(),
  overallScore: z.number().min(0).max(100),
  verdict: z.string().max(300),
  faults: z.array(z.object({
    code: z.string(),
    title: z.string(),
    severity: z.enum(["critical", "high", "medium", "low"]),
    probableCauses: z.array(z.string()).default([]),
    safetyWarning: z.string().optional(),
  })).default([]),
  repairs: z.array(z.object({
    title: z.string(),
    severity: z.enum(["critical", "high", "medium", "low"]),
    steps: z.array(z.string()).default([]),
  })).default([]),
  safetyAlerts: z.array(z.string()).default([]),
});

export const AgentChatRequestSchema = z.object({
  sessionId: z.string().min(1).max(120),
  message: z.string().trim().min(1).max(4000),
  mode: z.enum(["chat", "talk", "call"]),
  assessment: AgentAssessmentContextSchema.nullable(),
  history: z.array(z.object({
    role: z.enum(["user", "assistant"]),
    content: z.string().max(12000),
  })).max(40).default([]),
  imageBase64: z.string().max(4_000_000).optional(),
});

export const AgentResponseSchema = z.object({
  text: z.string().min(1),
  suggestedPrompts: z.array(z.string().min(1).max(160)).min(3).max(5),
  safetyWarning: z.string().nullable(),
});

export const AgentModelResponseSchema = z.object({
  text: z.string().trim().min(1),
  suggestedPrompts: z.array(z.string().trim().min(1).max(160)).max(5).optional(),
  safetyWarning: z.string().nullable().optional(),
});

export type AgentAssessmentContext = z.infer<typeof AgentAssessmentContextSchema>;
export type AgentChatRequest = z.infer<typeof AgentChatRequestSchema>;
export type AgentResponse = z.infer<typeof AgentResponseSchema>;
