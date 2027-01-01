"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useScan2Fix } from "./Scan2FixContext";
import { assessmentContextFromReport } from "@/lib/agent/engine";
import { fallbackPrompts } from "@/lib/agent/prompts";
import { AgentAssessmentContext, AgentResponse } from "@/lib/agent/types";
import { z } from "zod";

const AgentErrorResponseSchema = z.object({ message: z.string().optional() });

export type AgentMode = "chat" | "talk" | "call";
export type AgentCallState =
  | "Idle"
  | "Connecting"
  | "Listening"
  | "Thinking"
  | "Speaking"
  | "Ended"
  | "Error";

export interface AgentTurn {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
  mode: AgentMode;
  imageUrl?: string;
}

function isAgentTurn(value: unknown): value is AgentTurn {
  if (!value || typeof value !== "object") return false;
  const turn = value as Partial<AgentTurn>;
  return (
    typeof turn.id === "string" &&
    (turn.role === "user" || turn.role === "assistant") &&
    typeof turn.content === "string" &&
    typeof turn.createdAt === "string" &&
    (turn.mode === "chat" || turn.mode === "talk" || turn.mode === "call")
  );
}

interface AgentContextValue {
  mode: AgentMode;
  setMode: (mode: AgentMode) => void;
  turns: AgentTurn[];
  prompts: string[];
  isThinking: boolean;
  error: string | null;
  callState: AgentCallState;
  setCallState: (state: AgentCallState) => void;
  callSeconds: number;
  setCallSeconds: React.Dispatch<React.SetStateAction<number>>;
  muted: boolean;
  setMuted: (muted: boolean) => void;
  sendMessage: (
    message: string,
    mode?: AgentMode,
    imageBase64?: string,
    speakResponse?: boolean
  ) => Promise<AgentResponse>;
  clearThread: () => void;
  endCall: (summary?: string) => void;
  speak: (text: string) => Promise<void>;
  stopSpeaking: () => void;
  assessment: AgentAssessmentContext | null;
}

const AgentContext = createContext<AgentContextValue | null>(null);
const THREAD_KEY = "scan2fix-agent-threads-v2";
const LEGACY_THREAD_KEY = "scan2fix-agent-thread-v1";

export function AgentProvider({ children }: { children: React.ReactNode }) {
  const { activeAppliance, report } = useScan2Fix();
  const threadKey = `${THREAD_KEY}:${activeAppliance.id}`;
  const [mode, setMode] = useState<AgentMode>("chat");
  const [turns, setTurns] = useState<AgentTurn[]>([]);
  const [loadedThreadKey, setLoadedThreadKey] = useState<string | null>(null);
  const [isThinking, setIsThinking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [callState, setCallState] = useState<AgentCallState>("Idle");
  const [callSeconds, setCallSeconds] = useState(0);
  const [muted, setMuted] = useState(false);
  const [dynamicPrompts, setDynamicPrompts] = useState<string[]>([]);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const requestInFlightRef = useRef(false);

  const assessment = useMemo(
    () => {
      if (report.overallScore === null) return null;
      return assessmentContextFromReport({
        applianceName: activeAppliance.name,
        applianceCategory: activeAppliance.category,
        brand: activeAppliance.brand,
        model: activeAppliance.model,
        overallScore: report.overallScore,
        verdict: report.verdict,
        faults: report.faults,
        repairs: report.repairs,
      });
    },
    [activeAppliance.name, activeAppliance.category, activeAppliance.brand, activeAppliance.model, report]
  );

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      try {
        const saved = window.localStorage.getItem(threadKey);
        const legacy = saved ? null : window.localStorage.getItem(LEGACY_THREAD_KEY);
        const serialized = saved ?? legacy;
        const restored = serialized ? JSON.parse(serialized) : [];
        if (!Array.isArray(restored) || !restored.every(isAgentTurn)) {
          throw new Error("Saved agent history has an invalid format.");
        }
        setTurns(restored.slice(-80));
        if (legacy && restored.length > 0) {
          window.localStorage.setItem(threadKey, JSON.stringify(restored.slice(-80)));
          window.localStorage.removeItem(LEGACY_THREAD_KEY);
        }
        setLoadedThreadKey(threadKey);
      } catch {
        setTurns([]);
        setError("Could not restore saved agent history for this device.");
      }
    });
    return () => {
      active = false;
    };
  }, [threadKey]);

  useEffect(() => {
    if (loadedThreadKey !== threadKey) return;
    try {
      window.localStorage.setItem(threadKey, JSON.stringify(turns.slice(-80)));
    } catch {
      queueMicrotask(() =>
        setError("Could not save agent conversation history on this device.")
      );
    }
  }, [loadedThreadKey, threadKey, turns]);

  useEffect(() => {
    return () => {
      audioRef.current?.pause();
      if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
      window.speechSynthesis?.cancel();
    };
  }, []);

  const stopSpeaking = useCallback(() => {
    audioRef.current?.pause();
    audioRef.current = null;
    if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
    audioUrlRef.current = null;
    window.speechSynthesis?.cancel();
  }, []);

  const speak = useCallback(async (text: string) => {
    if (muted) return;
    stopSpeaking();
    try {
      const response = await fetch("/api/agent/tts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text }),
      });
      if (response.ok) {
        const blob = await response.blob();
        const url = URL.createObjectURL(blob);
        audioUrlRef.current = url;
        const audio = new Audio(url);
        audioRef.current = audio;
        const releaseAudio = () => {
          URL.revokeObjectURL(url);
          if (audioUrlRef.current === url) audioUrlRef.current = null;
          if (audioRef.current === audio) audioRef.current = null;
        };
        audio.onended = releaseAudio;
        audio.onerror = releaseAudio;
        try {
          await audio.play();
          return;
        } catch {
          releaseAudio();
        }
      }
    } catch {
      // Browser speech synthesis is the fallback below.
    }

    if ("speechSynthesis" in window) {
      await new Promise<void>((resolve) => {
        const utterance = new SpeechSynthesisUtterance(text);
        const voices = window.speechSynthesis.getVoices();
        utterance.voice =
          voices.find((voice) => /^en/i.test(voice.lang) && /natural|google|samantha/i.test(voice.name)) ??
          voices.find((voice) => /^en/i.test(voice.lang)) ??
          null;
        utterance.rate = 1;
        utterance.onend = () => resolve();
        utterance.onerror = () => resolve();
        window.speechSynthesis.speak(utterance);
      });
    }
  }, [muted, stopSpeaking]);

  const sendMessage = useCallback(async (
    message: string,
    messageMode: AgentMode = mode,
    imageBase64?: string,
    speakResponse = true
  ) => {
    const clean = message.trim();
    if (!clean) throw new Error("Message cannot be empty.");
    if (requestInFlightRef.current) throw new Error("Wait for the current agent response to finish.");
    requestInFlightRef.current = true;
    setError(null);
    setIsThinking(true);
    const userTurn: AgentTurn = {
      id: `turn-${Date.now()}-u`,
      role: "user",
      content: clean,
      createdAt: new Date().toISOString(),
      mode: messageMode,
      imageUrl: imageBase64 ? `data:image/jpeg;base64,${imageBase64}` : undefined,
    };
    setTurns((prev) => [...prev, userTurn]);

    try {
      const response = await fetch("/api/agent/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          sessionId: "scan2fix-local-session",
          message: clean,
          mode: messageMode,
          assessment,
          history: [...turns, userTurn].slice(-40).map((turn) => ({
            role: turn.role,
            content: turn.content,
          })),
          imageBase64,
        }),
      });
      if (!response.ok) {
        const payload: unknown = await response.json().catch(() => null);
        const errorResponse = AgentErrorResponseSchema.safeParse(payload);
        throw new Error(
          (errorResponse.success && errorResponse.data.message) ||
            `Agent request failed (${response.status}).`
        );
      }
      const result = (await response.json()) as AgentResponse;
      setDynamicPrompts(
        Array.isArray(result.suggestedPrompts) && result.suggestedPrompts.length >= 3
          ? result.suggestedPrompts.slice(0, 5)
          : fallbackPrompts(assessment, clean)
      );
      const assistantTurn: AgentTurn = {
        id: `turn-${Date.now()}-a`,
        role: "assistant",
        content: result.text,
        createdAt: new Date().toISOString(),
        mode: messageMode,
      };
      setTurns((prev) => [...prev, assistantTurn]);
      if (speakResponse && (messageMode === "talk" || messageMode === "call")) {
        if (messageMode === "call") setCallState("Speaking");
        await speak(result.text);
      }
      return result;
    } catch (caught) {
      const messageText =
        caught instanceof Error ? caught.message : "The agent could not answer.";
      setError(messageText);
      throw caught;
    } finally {
      requestInFlightRef.current = false;
      setIsThinking(false);
    }
  }, [assessment, mode, speak, turns]);

  const prompts = useMemo(
    () => dynamicPrompts.length >= 3 ? dynamicPrompts : fallbackPrompts(assessment),
    [assessment, dynamicPrompts]
  );

  const clearThread = useCallback(() => {
    setTurns([]);
    setError(null);
    try {
      window.localStorage.removeItem(threadKey);
    } catch {
      setError("Could not clear saved agent history.");
    }
  }, [threadKey]);

  const endCall = useCallback((summary?: string) => {
    stopSpeaking();
    setCallState("Ended");
    if (summary?.trim()) {
      setTurns((prev) => [
        ...prev,
        {
          id: `turn-${Date.now()}-summary`,
          role: "assistant",
          content: `**Post-Call Wrap-Up**\n${summary.trim()}`,
          createdAt: new Date().toISOString(),
          mode: "call",
        },
      ]);
    }
  }, [stopSpeaking]);

  const value: AgentContextValue = {
    mode,
    setMode,
    turns,
    prompts,
    isThinking,
    error,
    callState,
    setCallState,
    callSeconds,
    setCallSeconds,
    muted,
    setMuted,
    sendMessage,
    clearThread,
    endCall,
    speak,
    stopSpeaking,
    assessment,
  };

  return <AgentContext.Provider value={value}>{children}</AgentContext.Provider>;
}

export function useAgent() {
  const context = useContext(AgentContext);
  if (!context) throw new Error("useAgent must be used within AgentProvider");
  return context;
}
