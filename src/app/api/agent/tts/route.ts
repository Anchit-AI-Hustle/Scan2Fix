import { NextRequest, NextResponse } from "next/server";
import { enforceAgentRateLimit, getAgentEnvironment } from "@/lib/agent/runtime";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  if (!(await enforceAgentRateLimit(request, "tts"))) {
    return NextResponse.json(
      { error: "RATE_LIMITED", message: "Too many speech requests. Wait one minute and try again." },
      { status: 429, headers: { "retry-after": "60" } }
    );
  }
  let json: { text?: unknown };
  try {
    json = await request.json();
  } catch {
    return NextResponse.json({ error: "INVALID_JSON", message: "Request body must be valid JSON." }, { status: 400 });
  }
  if (typeof json.text !== "string" || json.text.trim().length === 0 || json.text.length > 8000) {
    return NextResponse.json({ error: "VALIDATION_ERROR", message: "Text must be 1 to 8000 characters." }, { status: 422 });
  }

  const environment = getAgentEnvironment();
  const apiKey = environment.OPENAI_API_KEY;
  if (!apiKey) {
    return NextResponse.json({ error: "TTS_UNAVAILABLE", message: "No backend TTS key is configured." }, { status: 503 });
  }

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30_000);
    const response = await fetch("https://api.openai.com/v1/audio/speech", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: environment.OPENAI_TTS_MODEL || "tts-1",
        voice: environment.OPENAI_TTS_VOICE || "alloy",
        input: json.text,
        response_format: "mp3",
      }),
      signal: controller.signal,
    }).finally(() => clearTimeout(timeout));

    if (!response.ok) {
      const detail = await response.text();
      console.error("OpenAI TTS failed", response.status, detail.slice(0, 500));
      return NextResponse.json({ error: "TTS_FAILED", message: "Speech synthesis failed." }, { status: 502 });
    }
    return new NextResponse(await response.arrayBuffer(), {
      status: 200,
      headers: { "content-type": "audio/mpeg", "cache-control": "no-store" },
    });
  } catch (error) {
    console.error("OpenAI TTS unavailable", error);
    return NextResponse.json({ error: "TTS_FAILED", message: "Speech synthesis timed out or failed." }, { status: 502 });
  }
}
