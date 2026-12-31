import { NextRequest, NextResponse } from "next/server";
import {
  AgentChatRequestSchema,
  AgentModelResponseSchema,
  AgentResponseSchema,
} from "@/lib/agent/types";
import { enforceAgentRateLimit, getAgentEnvironment } from "@/lib/agent/runtime";
import { fallbackPrompts } from "@/lib/agent/prompts";
import { z } from "zod";

export const runtime = "nodejs";

const GeminiResponseSchema = z.object({
  candidates: z.array(
    z.object({
      content: z.object({
        parts: z.array(z.object({ text: z.string().optional() })).optional(),
      }).optional(),
    })
  ).optional(),
});

export async function POST(request: NextRequest) {
  if (!(await enforceAgentRateLimit(request, "chat"))) {
    return NextResponse.json(
      { error: "RATE_LIMITED", message: "Too many agent requests. Wait one minute and try again." },
      { status: 429, headers: { "retry-after": "60" } }
    );
  }
  const contentLength = Number(request.headers.get("content-length") || 0);
  if (contentLength > 6_000_000) {
    return NextResponse.json({ error: "PAYLOAD_TOO_LARGE", message: "Request exceeds 6 MB." }, { status: 413 });
  }

  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json({ error: "INVALID_JSON", message: "Request body must be valid JSON." }, { status: 400 });
  }

  const parsed = AgentChatRequestSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", message: "Invalid agent request.", issues: parsed.error.flatten() },
      { status: 422 }
    );
  }

  const environment = getAgentEnvironment();
  const apiKey = environment.GEMINI_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      { error: "AGENT_UNAVAILABLE", message: "AI chat is not configured. Add GEMINI_API_KEY to the runtime environment." },
      { status: 503 }
    );
  }

  const assessment = parsed.data.assessment;
  const system = [
    "You are Scan2Fix, a safety-first diagnostic assistant.",
    "Do not claim readings or repairs without evidence.",
    "Check electrical, gas, fire, battery, thermal, pressure, and structural risks before troubleshooting.",
    "For suspected gas leaks, never advise operating switches or breakers: tell the user to avoid flames, leave the building, and contact emergency gas services from outside.",
    "For electrical arcing or burning, advise switching off power only when the breaker is safely accessible; never tell the user to touch exposed wiring.",
    "For smoke, fire, overheating, swollen batteries, pressure, or structural danger, tell the user to move away and seek appropriate emergency or licensed professional help.",
    "Answer in clear Markdown with Safety Warning, Likely Causes, Safe Next Steps, and Parts/Tools when useful.",
    "Return exactly one JSON object with text and suggestedPrompts (3 to 5 strings).",
  ].join("\n");
  const context = assessment
    ? `Active assessment: ${JSON.stringify(assessment)}`
    : "No active assessment. Use general diagnostic mode.";
  const prompt = `${system}\n${context}\nUser: ${parsed.data.message}\nRecent history: ${JSON.stringify(parsed.data.history.slice(-10))}`;
  const parts: Array<Record<string, unknown>> = [{ text: prompt }];
  if (parsed.data.imageBase64) {
    parts.push({
      inlineData: {
        mimeType: "image/jpeg",
        data: parsed.data.imageBase64,
      },
    });
  }

  try {
    const model = environment.GEMINI_MODEL || "gemini-2.0-flash";
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20_000);
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
        body: JSON.stringify({
          contents: [{ role: "user", parts }],
          generationConfig: { responseMimeType: "application/json" },
        }),
        signal: controller.signal,
      }
    ).finally(() => clearTimeout(timeout));

    if (!response.ok) {
      const detail = await response.text();
      console.error("Gemini chat failed", response.status, detail.slice(0, 500));
      return NextResponse.json(
        { error: "AGENT_PROVIDER_FAILED", message: "The AI provider could not complete this request. Try again shortly." },
        { status: 502 }
      );
    }

    const upstreamPayload = GeminiResponseSchema.safeParse(await response.json());
    const raw = upstreamPayload.success
      ? upstreamPayload.data.candidates?.[0]?.content?.parts?.[0]?.text
      : undefined;
    if (typeof raw !== "string") {
      return NextResponse.json(
        { error: "AGENT_INVALID_RESPONSE", message: "The AI provider returned no response. Try again." },
        { status: 502 }
      );
    }

    let responseJson: unknown;
    try {
      responseJson = JSON.parse(raw);
    } catch {
      return NextResponse.json(
        { error: "AGENT_INVALID_RESPONSE", message: "The AI provider returned malformed data. Try again." },
        { status: 502 }
      );
    }
    const modelResponse = AgentModelResponseSchema.safeParse(responseJson);
    if (!modelResponse.success) {
      console.error("Gemini response failed schema validation", modelResponse.error.flatten());
      return NextResponse.json(
        { error: "AGENT_INVALID_RESPONSE", message: "The AI provider returned an unsupported response. Try again." },
        { status: 502 }
      );
    }
    const modelPrompts = modelResponse.data.suggestedPrompts ?? [];
    const suggestedPrompts = Array.from(
      new Set([...modelPrompts, ...fallbackPrompts(assessment, parsed.data.message)])
    ).slice(0, 5);
    const validatedResponse = AgentResponseSchema.safeParse({
      text: modelResponse.data.text,
      suggestedPrompts: suggestedPrompts.length >= 3
        ? suggestedPrompts
        : fallbackPrompts(assessment, parsed.data.message),
      safetyWarning:
        modelResponse.data.safetyWarning ?? null,
    });
    if (!validatedResponse.success) {
      console.error("Gemini response failed schema validation", validatedResponse.error.flatten());
      return NextResponse.json(
        { error: "AGENT_INVALID_RESPONSE", message: "The AI provider returned an unsupported response. Try again." },
        { status: 502 }
      );
    }
    return NextResponse.json(validatedResponse.data);
  } catch (error) {
    console.error("Gemini chat unavailable", error);
    return NextResponse.json(
      { error: "AGENT_PROVIDER_FAILED", message: "The AI provider timed out or could not be reached. Try again." },
      { status: 502 }
    );
  }
}
