import { getCloudflareContext } from "@opennextjs/cloudflare";

type AgentRuntimeEnvironment = {
  GEMINI_API_KEY?: string;
  GEMINI_MODEL?: string;
  OPENAI_API_KEY?: string;
  OPENAI_STT_MODEL?: string;
  OPENAI_TTS_MODEL?: string;
  OPENAI_TTS_VOICE?: string;
  AGENT_RATE_LIMITER?: {
    limit: (options: { key: string }) => Promise<{ success: boolean }>;
  };
};

function getEnvironment(): AgentRuntimeEnvironment {
  if (process.env.NODE_ENV === "production") {
    return getCloudflareContext().env as AgentRuntimeEnvironment;
  }
  return process.env as AgentRuntimeEnvironment;
}

export function getAgentEnvironment() {
  return getEnvironment();
}

export async function enforceAgentRateLimit(
  request: Request,
  route: string
): Promise<boolean> {
  const environment = getEnvironment();
  if (process.env.NODE_ENV !== "production") return true;

  const clientIp = request.headers.get("cf-connecting-ip");
  if (!clientIp || !environment.AGENT_RATE_LIMITER) {
    throw new Error("Cloudflare agent rate limiting is not configured.");
  }

  const result = await environment.AGENT_RATE_LIMITER.limit({
    key: `${clientIp}:${route}`,
  });
  return result.success;
}
