import { NextRequest, NextResponse } from "next/server";
import { AgentChatRequestSchema, AgentResponseSchema } from "@/lib/agent/types";
import { runAgentEngine } from "@/lib/agent/engine";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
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

  const fallback = runAgentEngine(parsed.data);
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return NextResponse.json(AgentResponseSchema.parse(fallback));
  }

  const assessment = parsed.data.assessment;
  const system = [
    "You are Scan2Fix, a safety-first diagnostic assistant.",
    "Do not claim readings or repairs without evidence.",
    "Check electrical, gas, fire, battery, thermal, pressure, and structural risks first.",
    "When risk is plausible, instruct the user to isolate power or fuel and seek a licensed professional.",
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
    const model = process.env.GEMINI_MODEL || "gemini-2.0-flash";
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20_000);
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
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
      return NextResponse.json(AgentResponseSchema.parse(fallback));
    }

    const payload = await response.json();
    const raw = payload?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (typeof raw !== "string") {
      return NextResponse.json(AgentResponseSchema.parse(fallback));
    }

    const parsedModel = AgentResponseSchema.safeParse(JSON.parse(raw));
    if (!parsedModel.success) {
      return NextResponse.json(AgentResponseSchema.parse(fallback));
    }
    return NextResponse.json(parsedModel.data);
  } catch (error) {
    console.error("Gemini chat unavailable", error);
    return NextResponse.json(AgentResponseSchema.parse(fallback));
  }
}
