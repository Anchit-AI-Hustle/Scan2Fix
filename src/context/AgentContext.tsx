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
  sendMessage: (message: string, mode?: AgentMode, imageBase64?: string) => Promise<AgentResponse>;
  clearThread: () => void;
  endCall: (summary?: string) => void;
  speak: (text: string) => Promise<void>;
  stopSpeaking: () => void;
  assessment: AgentAssessmentContext | null;
}

const AgentContext = createContext<AgentContextValue | null>(null);
const THREAD_KEY = "scan2fix-agent-thread-v1";

export function AgentProvider({ children }: { children: React.ReactNode }) {
  const { activeAppliance, report } = useScan2Fix();
  const [mode, setMode] = useState<AgentMode>("chat");
  const [turns, setTurns] = useState<AgentTurn[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      const saved = window.localStorage.getItem(THREAD_KEY);
      return saved ? JSON.parse(saved).slice(-80) : [];
    } catch {
      console.error("Could not restore the previous agent thread.");
      return [];
    }
  });
  const [isThinking, setIsThinking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [callState, setCallState] = useState<AgentCallState>("Idle");
  const [callSeconds, setCallSeconds] = useState(0);
  const [muted, setMuted] = useState(false);
  const [dynamicPrompts, setDynamicPrompts] = useState<string[]>([]);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const assessment = useMemo(
    () => assessmentContextFromReport({
      applianceName: activeAppliance.name,
      applianceCategory: activeAppliance.category,
      overallScore: report.overallScore,
      verdict: report.verdict,
      faults: report.faults,
      repairs: report.repairs,
    }),
    [activeAppliance.name, activeAppliance.category, report]
  );

  useEffect(() => {
    try {
      window.localStorage.setItem(THREAD_KEY, JSON.stringify(turns.slice(-80)));
    } catch {
      console.error("Could not save agent conversation history.");
    }
  }, [turns]);

  useEffect(() => {
    return () => {
      audioRef.current?.pause();
      window.speechSynthesis?.cancel();
    };
  }, []);

  const stopSpeaking = useCallback(() => {
    audioRef.current?.pause();
    audioRef.current = null;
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
        const audio = new Audio(url);
        audioRef.current = audio;
        audio.onended = () => URL.revokeObjectURL(url);
        await audio.play();
        return;
      }
    } catch {
      // Browser speech synthesis is the fallback below.
    }

    if ("speechSynthesis" in window) {
      const utterance = new SpeechSynthesisUtterance(text);
      const voices = window.speechSynthesis.getVoices();
      utterance.voice =
        voices.find((voice) => /^en/i.test(voice.lang) && /natural|google|samantha/i.test(voice.name)) ??
        voices.find((voice) => /^en/i.test(voice.lang)) ??
        null;
      utterance.rate = 1;
      window.speechSynthesis.speak(utterance);
    }
  }, [muted, stopSpeaking]);

  const sendMessage = useCallback(async (
    message: string,
    messageMode: AgentMode = mode,
    imageBase64?: string
  ) => {
    const clean = message.trim();
    if (!clean) throw new Error("Message cannot be empty.");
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
        const payload = await response.json().catch(() => null);
        throw new Error(payload?.message || `Agent request failed (${response.status}).`);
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
      if (messageMode === "talk" || messageMode === "call") {
        await speak(result.text);
      }
      return result;
    } catch (caught) {
      const messageText =
        caught instanceof Error ? caught.message : "The agent could not answer.";
      setError(messageText);
      throw caught;
    } finally {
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
      window.localStorage.removeItem(THREAD_KEY);
    } catch {
      setError("Could not clear saved agent history.");
    }
  }, []);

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
