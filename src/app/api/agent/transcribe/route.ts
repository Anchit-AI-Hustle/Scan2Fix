import { NextRequest, NextResponse } from "next/server";
import { enforceAgentRateLimit, getAgentEnvironment } from "@/lib/agent/runtime";
import { z } from "zod";

export const runtime = "nodejs";

const TranscriptionResponseSchema = z.object({ text: z.string() });

export async function POST(request: NextRequest) {
  if (!(await enforceAgentRateLimit(request, "transcribe"))) {
    return NextResponse.json(
      { error: "RATE_LIMITED", message: "Too many audio requests. Wait one minute and try again." },
      { status: 429, headers: { "retry-after": "60" } }
    );
  }
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: "INVALID_FORM", message: "Request must contain valid form data." }, { status: 400 });
  }
  const file = form.get("audio");
  if (!(file instanceof Blob)) {
    return NextResponse.json({ error: "VALIDATION_ERROR", message: "Audio file is required." }, { status: 422 });
  }
  if (file.size > 10_000_000) {
    return NextResponse.json({ error: "PAYLOAD_TOO_LARGE", message: "Audio exceeds 10 MB." }, { status: 413 });
  }

  const environment = getAgentEnvironment();
  const apiKey = environment.OPENAI_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      { error: "STT_UNAVAILABLE", message: "Configure OPENAI_API_KEY for backend transcription. Browser speech recognition may still be available." },
      { status: 503 }
    );
  }

  const upstream = new FormData();
  const extension = file.type.includes("mp4") ? "mp4" : file.type.includes("ogg") ? "ogg" : "webm";
  upstream.append("file", file, `recording.${extension}`);
  upstream.append("model", environment.OPENAI_STT_MODEL || "whisper-1");
  upstream.append("response_format", "json");

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30_000);
    const response = await fetch("https://api.openai.com/v1/audio/transcriptions", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}` },
      body: upstream,
      signal: controller.signal,
    }).finally(() => clearTimeout(timeout));

    if (!response.ok) {
      const detail = await response.text();
      console.error("OpenAI transcription failed", response.status, detail.slice(0, 500));
      return NextResponse.json({ error: "STT_FAILED", message: "Transcription provider failed." }, { status: 502 });
    }
    const payload = TranscriptionResponseSchema.safeParse(await response.json());
    if (!payload.success) {
      return NextResponse.json({ error: "STT_FAILED", message: "Provider returned no transcript." }, { status: 502 });
    }
    return NextResponse.json({ text: payload.data.text });
  } catch (error) {
    console.error("OpenAI transcription unavailable", error);
    return NextResponse.json({ error: "STT_FAILED", message: "Transcription timed out or failed." }, { status: 502 });
  }
}
