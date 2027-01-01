"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  AudioLines,
  ChevronDown,
  CircleStop,
  ImagePlus,
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  Send,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { useAgent, AgentMode } from "@/context/AgentContext";
import { z } from "zod";

const TranscriptionResultSchema = z.object({
  text: z.string().optional(),
  message: z.string().optional(),
});

function currentTimestamp() {
  return Date.now();
}

function formatSeconds(seconds: number) {
  const minutes = Math.floor(seconds / 60).toString().padStart(2, "0");
  const remainder = (seconds % 60).toString().padStart(2, "0");
  return `${minutes}:${remainder}`;
}

function compressImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    const url = URL.createObjectURL(file);
    image.onload = () => {
      const scale = Math.min(1, 1600 / Math.max(image.width, image.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      const context = canvas.getContext("2d");
      if (!context) {
        URL.revokeObjectURL(url);
        reject(new Error("Could not prepare image."));
        return;
      }
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL("image/jpeg", 0.82).split(",")[1]);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Could not read the selected image."));
    };
    image.src = url;
  });
}

export default function AgentPage() {
  const {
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
  } = useAgent();
  const [input, setInput] = useState("");
  const [imageName, setImageName] = useState("");
  const [imageBase64, setImageBase64] = useState<string | undefined>();
  const [liveTranscript, setLiveTranscript] = useState("");
  const [talkListening, setTalkListening] = useState(false);
  const [permissionError, setPermissionError] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [micMuted, setMicMuted] = useState(false);
  const mediaRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recognitionRef = useRef<any>(null);
  const liveTranscriptRef = useRef("");
  const callActiveRef = useRef(false);
  const callProcessingRef = useRef(false);
  const callSpeechDetectedRef = useRef(false);
  const callSilenceMsRef = useRef(0);
  const callSegmentStartedAtRef = useRef(0);
  const callAnalyserRef = useRef<AnalyserNode | null>(null);
  const callAudioContextRef = useRef<AudioContext | null>(null);
  const callVadTimerRef = useRef<number | null>(null);
  const pendingCallTurnRef = useRef<Promise<void>>(Promise.resolve());
  const callConversationRef = useRef<string[]>([]);
  const turnsRef = useRef(turns);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      const photo = sessionStorage.getItem("scan2fix-device-photo");
      if (!photo) return;
      sessionStorage.removeItem("scan2fix-device-photo");
      setImageName("Device photo from scan");
      setImageBase64(photo);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    turnsRef.current = turns;
  }, [turns]);

  useEffect(() => {
    if (callState !== "Listening" && callState !== "Speaking" && callState !== "Thinking") return;
    const timer = window.setInterval(() => setCallSeconds((value) => value + 1), 1000);
    return () => window.clearInterval(timer);
  }, [callState, setCallSeconds]);

  useEffect(() => {
    return () => {
      recognitionRef.current?.abort();
      if (recorderRef.current?.state === "recording") recorderRef.current.stop();
      mediaRef.current?.getTracks().forEach((track) => track.stop());
      if (callVadTimerRef.current !== null) window.clearInterval(callVadTimerRef.current);
      if (callAudioContextRef.current?.state !== "closed") {
        void callAudioContextRef.current?.close();
      }
    };
  }, []);


  const submit = async (message = input) => {
    const clean = message.trim();
    if (!clean) return;
    setInput("");
    setImageName("");
    try {
      await sendMessage(clean, mode, imageBase64);
    } catch (caught) {
      setPermissionError(caught instanceof Error ? caught.message : "The agent request failed.");
    } finally {
      setImageBase64(undefined);
    }
  };

  const handleImage = async (file?: File) => {
    if (!file) return;
    setPermissionError(null);
    try {
      setImageName(file.name);
      setImageBase64(await compressImage(file));
    } catch (caught) {
      setPermissionError(caught instanceof Error ? caught.message : "Could not attach image.");
    }
  };

  const transcribeBlob = async (blob: Blob) => {
    const form = new FormData();
    const extension = blob.type.includes("mp4") ? "mp4" : blob.type.includes("ogg") ? "ogg" : "webm";
    form.append("audio", blob, `recording.${extension}`);
    const response = await fetch("/api/agent/transcribe", { method: "POST", body: form });
    const payload: unknown = await response.json().catch(() => null);
    const result = TranscriptionResultSchema.safeParse(payload);
    if (!response.ok) {
      throw new Error(
        result.success && result.data.message
          ? result.data.message
          : "Audio transcription failed."
      );
    }
    return result.success ? result.data.text ?? "" : "";
  };

  const askCallPrompt = async (prompt: string) => {
    callConversationRef.current.push(`You: ${prompt}`);
    const active = callActiveRef.current;
    if (active) {
      callProcessingRef.current = true;
      mediaRef.current?.getAudioTracks().forEach((track) => {
        track.enabled = false;
      });
      setCallState("Thinking");
    }
    try {
      const result = await sendMessage(prompt, "call");
      callConversationRef.current.push(`Agent: ${result.text}`);
      if (active && callActiveRef.current) {
        mediaRef.current?.getAudioTracks().forEach((track) => {
          track.enabled = !micMuted;
        });
        callProcessingRef.current = false;
        setCallState("Listening");
      } else {
        setCallState("Idle");
      }
    } catch (caught) {
      setPermissionError(caught instanceof Error ? caught.message : "The agent request failed.");
      if (active && callActiveRef.current) {
        mediaRef.current?.getAudioTracks().forEach((track) => {
          track.enabled = !micMuted;
        });
        callProcessingRef.current = false;
        setCallState("Listening");
      } else {
        setCallState("Idle");
      }
    }
  };

  const startTalk = async () => {
    stopSpeaking();
    setPermissionError(null);
    liveTranscriptRef.current = "";
    setLiveTranscript("");
    if (!navigator.mediaDevices?.getUserMedia) {
      setPermissionError("Microphone recording is not supported in this browser.");
      return;
    }

    const SpeechRecognition =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (SpeechRecognition) {
      const recognition = new SpeechRecognition();
      recognition.continuous = false;
      recognition.interimResults = true;
      recognition.lang = "en-IN";
      recognition.onresult = (event: any) => {
        const transcript = Array.from(event.results)
          .map((result: any) => result[0]?.transcript)
          .join("");
        liveTranscriptRef.current = transcript;
        setLiveTranscript(transcript);
      };
      recognition.onend = () => {
        const transcript = liveTranscriptRef.current.trim();
        recognitionRef.current = null;
        setTalkListening(false);
        if (transcript) void submit(transcript);
        liveTranscriptRef.current = "";
        setLiveTranscript("");
      };
      recognition.onerror = (event: any) => {
        setPermissionError(event.error === "not-allowed"
          ? "Microphone permission was denied."
          : "Speech recognition stopped. Try again.");
        setTalkListening(false);
      };
      try {
        recognition.start();
        recognitionRef.current = recognition;
        setTalkListening(true);
        return;
      } catch {
        recognitionRef.current = null;
      }
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      mediaRef.current = stream;
      const mimeType = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm"]
        .find((type) => MediaRecorder.isTypeSupported(type));
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      const chunks: Blob[] = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.push(event.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((track) => track.stop());
        mediaRef.current = null;
        setTalkListening(false);
        try {
          const transcript = await transcribeBlob(new Blob(chunks, { type: recorder.mimeType }));
          if (!transcript.trim()) throw new Error("No speech was detected.");
          setLiveTranscript(transcript);
          await submit(transcript);
          setLiveTranscript("");
        } catch (caught) {
          setPermissionError(caught instanceof Error ? caught.message : "Could not transcribe audio.");
        }
      };
      recorderRef.current = recorder;
      recorder.start();
      setTalkListening(true);
    } catch (caught) {
      setTalkListening(false);
      setPermissionError(
        caught instanceof Error && /not allowed|permission/i.test(caught.message)
          ? "Microphone permission was denied."
          : "Microphone capture failed."
      );
    }
  };

  const stopTalk = () => {
    if (recognitionRef.current) {
      recognitionRef.current.stop();
      return;
    }
    if (recorderRef.current?.state === "recording") recorderRef.current.stop();
  };

  const startCall = async () => {
    stopSpeaking();
    setCallSeconds(0);
    setCallState("Connecting");
    setPermissionError(null);
    callActiveRef.current = true;
    callProcessingRef.current = false;
    callSpeechDetectedRef.current = false;
    callConversationRef.current = [];

    // 1. Prefer native browser SpeechRecognition for zero-key live hands-free Call Mode
    const SpeechRecognitionCtor =
      (window as unknown as Record<string, unknown>).SpeechRecognition ||
      (window as unknown as Record<string, unknown>).webkitSpeechRecognition;
    if (typeof SpeechRecognitionCtor === "function") {
      const listenOnce = () => {
        if (!callActiveRef.current) return;
        const recognition = new (SpeechRecognitionCtor as new () => {
          continuous: boolean;
          interimResults: boolean;
          lang: string;
          onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript?: string }>> }) => void) | null;
          onend: (() => void) | null;
          onerror: ((ev: { error?: string }) => void) | null;
          start: () => void;
          stop: () => void;
          abort: () => void;
        })();
        recognition.continuous = false;
        recognition.interimResults = true;
        recognition.lang = "en-IN";
        liveTranscriptRef.current = "";
        setLiveTranscript("");
        setCallState("Listening");

        recognition.onresult = (event) => {
          const transcript = Array.from(event.results)
            .map((r) => r[0]?.transcript ?? "")
            .join("")
            .trim();
          liveTranscriptRef.current = transcript;
          setLiveTranscript(transcript);
        };

        recognition.onerror = (event) => {
          if (event.error === "not-allowed" || event.error === "service-not-allowed") {
            setPermissionError("Microphone permission was denied.");
            callActiveRef.current = false;
            setCallState("Error");
          }
        };

        recognition.onend = () => {
          recognitionRef.current = null;
          const heard = liveTranscriptRef.current.trim();
          liveTranscriptRef.current = "";
          setLiveTranscript("");
          if (!callActiveRef.current) return;
          if (!heard) {
            window.setTimeout(() => {
              if (callActiveRef.current && !callProcessingRef.current) listenOnce();
            }, 300);
            return;
          }
          callProcessingRef.current = true;
          setCallState("Thinking");
          pendingCallTurnRef.current = (async () => {
            try {
              callConversationRef.current.push(`You: ${heard}`);
              const result = await sendMessage(heard, "call", undefined, false);
              callConversationRef.current.push(`Agent: ${result.text}`);
              if (callActiveRef.current) {
                setCallState("Speaking");
                await speak(result.text);
              }
            } catch (caught) {
              setPermissionError(
                caught instanceof Error ? caught.message : "The agent request failed."
              );
            } finally {
              callProcessingRef.current = false;
              if (callActiveRef.current) {
                listenOnce();
              }
            }
          })();
        };

        try {
          recognitionRef.current = recognition;
          recognition.start();
        } catch {
          recognitionRef.current = null;
          setPermissionError("Could not start live speech recognition.");
          callActiveRef.current = false;
          setCallState("Error");
        }
      };

      listenOnce();
      return;
    }

    try {
      if (!navigator.mediaDevices?.getUserMedia || !("MediaRecorder" in window) || !window.AudioContext) {
        throw new Error("Live call audio is not supported in this browser. Use Talk mode instead.");
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      mediaRef.current = stream;
      stream.getAudioTracks().forEach((track) => {
        track.enabled = !micMuted;
      });
      const audioContext = new AudioContext();
      await audioContext.resume();
      const analyser = audioContext.createAnalyser();
      analyser.fftSize = 1024;
      audioContext.createMediaStreamSource(stream).connect(analyser);
      callAudioContextRef.current = audioContext;
      callAnalyserRef.current = analyser;
      callSegmentStartedAtRef.current = currentTimestamp();
      setCallState("Listening");
      const mimeType = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm"]
        .find((type) => MediaRecorder.isTypeSupported(type));
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      recorderRef.current = recorder;
      let chunks: Blob[] = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.push(event.data);
      };
      recorder.onstop = () => {
        const audio = new Blob(chunks, { type: recorder.mimeType || "audio/webm" });
        chunks = [];
        const hasSpeech = callSpeechDetectedRef.current;
        callSpeechDetectedRef.current = false;
        const processTurn = async () => {
          if (!hasSpeech || audio.size === 0) {
            if (callActiveRef.current) {
              callProcessingRef.current = false;
              recorder.start(250);
            }
            return;
          }
          setCallState("Thinking");
          mediaRef.current?.getAudioTracks().forEach((track) => {
            track.enabled = false;
          });
          try {
            const transcript = (await transcribeBlob(audio)).trim();
            if (!transcript) throw new Error("No speech was detected. Try speaking closer to the microphone.");
            callConversationRef.current.push(`You: ${transcript}`);
            liveTranscriptRef.current = transcript;
            setLiveTranscript(transcript);
            const result = await sendMessage(transcript, "call", undefined, false);
            callConversationRef.current.push(`Agent: ${result.text}`);
            if (callActiveRef.current) {
              setCallState("Speaking");
              await speak(result.text);
            }
          } catch (caught) {
            const message = caught instanceof Error ? caught.message : "Call audio failed.";
            setPermissionError(message);
            if (callActiveRef.current) {
              setCallState("Error");
              callActiveRef.current = false;
            }
            if (callVadTimerRef.current !== null) {
              window.clearInterval(callVadTimerRef.current);
              callVadTimerRef.current = null;
            }
            mediaRef.current?.getTracks().forEach((track) => track.stop());
            mediaRef.current = null;
            if (callAudioContextRef.current?.state !== "closed") {
              void callAudioContextRef.current?.close();
            }
          } finally {
            if (callActiveRef.current) {
              callProcessingRef.current = false;
              callSilenceMsRef.current = 0;
              callSegmentStartedAtRef.current = currentTimestamp();
              mediaRef.current?.getAudioTracks().forEach((track) => {
                track.enabled = !micMuted;
              });
              setCallState("Listening");
              if (recorder.state === "inactive") recorder.start(250);
            }
          }
        };
        pendingCallTurnRef.current = processTurn();
      };
      recorder.start(250);
      const samples = new Uint8Array(analyser.fftSize);
      callVadTimerRef.current = window.setInterval(() => {
        if (!callActiveRef.current || callProcessingRef.current || recorder.state !== "recording") return;
        analyser.getByteTimeDomainData(samples);
        const sumSquares = samples.reduce((sum, sample) => {
          const amplitude = (sample - 128) / 128;
          return sum + amplitude * amplitude;
        }, 0);
        const rms = Math.sqrt(sumSquares / samples.length);
        if (!micMuted && rms >= 0.025) {
          callSpeechDetectedRef.current = true;
          callSilenceMsRef.current = 0;
          if (callSegmentStartedAtRef.current === 0) callSegmentStartedAtRef.current = currentTimestamp();
        } else if (callSpeechDetectedRef.current) {
          callSilenceMsRef.current += 100;
        }
        const maxTurnReached = currentTimestamp() - callSegmentStartedAtRef.current >= 15_000;
        if (callSpeechDetectedRef.current && (callSilenceMsRef.current >= 1_200 || maxTurnReached)) {
          callProcessingRef.current = true;
          recorder.stop();
        }
      }, 100);
    } catch (caught) {
      callActiveRef.current = false;
      mediaRef.current?.getTracks().forEach((track) => track.stop());
      mediaRef.current = null;
      if (callAudioContextRef.current?.state !== "closed") {
        await callAudioContextRef.current?.close();
      }
      callAudioContextRef.current = null;
      setCallState("Error");
      setPermissionError(
        caught instanceof Error
          ? caught.message
          : "Microphone permission was denied or the call device is unavailable."
      );
    }
  };

  const stopCall = async () => {
    callActiveRef.current = false;
    callProcessingRef.current = true;
    if (callVadTimerRef.current !== null) {
      window.clearInterval(callVadTimerRef.current);
      callVadTimerRef.current = null;
    }
    stopSpeaking();
    const recorder = recorderRef.current;
    if (recorder?.state === "recording") {
      const stopped = new Promise<void>((resolve) => {
        recorder.addEventListener("stop", () => resolve(), { once: true });
      });
      recorder.stop();
      await stopped;
    }
    mediaRef.current?.getTracks().forEach((track) => track.stop());
    mediaRef.current = null;
    await pendingCallTurnRef.current;
    await callAudioContextRef.current?.close();
    callAudioContextRef.current = null;
    callAnalyserRef.current = null;
    const callTurns = turnsRef.current.filter((turn) => turn.mode === "call");
    const latestGuidance = callTurns
      .filter((turn) => turn.role === "assistant")
      .slice(-2)
      .map((turn) => turn.content.trim().slice(0, 320));
    const summary = latestGuidance.length
      ? `Key Findings & Next Steps\nBased on the latest agent guidance:\n${latestGuidance.map((text) => `- ${text}`).join("\n")}`
      : "Key Findings & Next Steps\nNo completed agent response was recorded during this call.";
    endCall(summary);
  };

  const reconnectCall = () => void startCall();

  return (
    <div className="space-y-5">
      <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 sm:p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-50">Assessment Agent</h1>
            <p className="text-xs text-slate-400 mt-1">
              {assessment ? `Active assessment: ${assessment.applianceName}` : "General diagnostic assistant"}
            </p>
          </div>
          <div className="flex items-center gap-1 rounded-xl border border-slate-800 bg-slate-950 p-1" aria-label="Agent mode">
            {(["chat", "talk", "call"] as AgentMode[]).map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => setMode(item)}
                className={`px-3 py-2 rounded-lg text-xs font-semibold capitalize ${
                  mode === item
                    ? "bg-emerald-500 text-slate-950"
                    : "text-slate-400 hover:text-slate-100"
                }`}
              >
                {item}
              </button>
            ))}
          </div>
        </div>
      </section>

      {(error || permissionError) && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200 flex items-start justify-between gap-3">
          <span>{permissionError || error}</span>
          {mode === "call" && callState === "Error" && (
            <button type="button" onClick={reconnectCall} className="font-semibold text-rose-100">
              Reconnect
            </button>
          )}
        </div>
      )}

      {mode === "chat" && (
        <section className="rounded-2xl border border-slate-800 bg-slate-900/60 min-h-[520px] flex flex-col">
          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {turns.length === 0 && (
              <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 text-sm text-slate-300">
                Ask about the active assessment or attach a follow-up photo.
              </div>
            )}
            {turns.map((turn) => (
              <div
                key={turn.id}
                className={`max-w-[88%] rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                  turn.role === "user"
                    ? "ml-auto bg-emerald-500/15 border border-emerald-500/30 text-emerald-50"
                    : "bg-slate-950 border border-slate-800 text-slate-200"
                }`}
              >
                {turn.imageUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={turn.imageUrl} alt="Follow-up diagnostic" className="max-h-48 rounded-lg mb-3" />
                )}
                <div className="space-y-1">
                  {turn.content.split("\n").map((line, index) => {
                    const heading = line.match(/^\*\*(.+)\*\*$/);
                    const listItem = line.match(/^-\s+(.+)$/);
                    const numberedItem = line.match(/^\d+\.\s+(.+)$/);
                    if (heading) {
                      return <div key={`${turn.id}-${index}`} className="pt-1 font-semibold text-emerald-200">{heading[1]}</div>;
                    }
                    if (listItem || numberedItem) {
                      return <div key={`${turn.id}-${index}`} className="pl-2 before:mr-2 before:text-emerald-400 before:content-['•']">{listItem?.[1] ?? numberedItem?.[1]}</div>;
                    }
                    return <div key={`${turn.id}-${index}`}>{line}</div>;
                  })}
                </div>
              </div>
            ))}
            {isThinking && (
              <div className="text-xs text-slate-400 animate-pulse">Analyzing assessment context...</div>
            )}
          </div>

          <div className="border-t border-slate-800 p-3 space-y-3">
            <div className="flex flex-wrap gap-2">
              {prompts.slice(0, 5).map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  disabled={isThinking}
                  onClick={() => void submit(prompt)}
                  className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs text-emerald-200 hover:bg-emerald-500/20 disabled:opacity-50"
                >
                  {prompt}
                </button>
              ))}
            </div>
            {imageName && (
              <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-300">
                <span className="truncate">Photo: {imageName}</span>
                <button type="button" onClick={() => { setImageName(""); setImageBase64(undefined); }} aria-label="Remove image">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
            <div className="flex items-end gap-2">
              <label className="shrink-0 rounded-xl border border-slate-700 bg-slate-950 p-2.5 text-slate-400 hover:text-slate-100 cursor-pointer" title="Attach follow-up photo">
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
                  className="hidden"
                  onChange={(event) => void handleImage(event.target.files?.[0])}
                />
                <ImagePlus className="w-4 h-4" />
              </label>
              <textarea
                value={input}
                onChange={(event) => setInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey) {
                    event.preventDefault();
                    void submit();
                  }
                }}
                rows={2}
                placeholder="Ask about the diagnosis..."
                className="min-h-[44px] flex-1 resize-none rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
              />
              <button
                type="button"
                disabled={isThinking || !input.trim()}
                onClick={() => void submit()}
                className="shrink-0 rounded-xl bg-emerald-500 p-3 text-slate-950 disabled:opacity-50"
                aria-label="Send message"
              >
                <Send className="w-4 h-4" />
              </button>
            </div>
          </div>
        </section>
      )}

      {mode === "talk" && (
        <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 min-h-[520px] flex flex-col items-center justify-center gap-5 text-center">
          <div className={`w-28 h-28 rounded-full border-4 flex items-center justify-center ${liveTranscript ? "border-emerald-400 bg-emerald-500/20 animate-pulse" : "border-slate-700 bg-slate-950"}`}>
            <Mic className="w-9 h-9 text-emerald-300" />
          </div>
          <div>
            <div className="text-sm font-semibold text-slate-100">Push to Talk</div>
            <div className="mt-1 min-h-12 max-w-xl text-xs text-slate-400">
              {liveTranscript || (talkListening ? "Listening. Tap Stop listening to send your turn." : "Tap the microphone, speak, then stop to send.")}
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 max-w-3xl">
            {prompts.slice(0, 5).map((prompt) => (
              <button
                key={prompt}
                type="button"
                disabled={isThinking}
                onClick={() => void submit(prompt)}
                className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200"
              >
                {prompt}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => talkListening ? stopTalk() : void startTalk()}
            disabled={isThinking}
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-5 py-3 text-sm font-bold text-slate-950 disabled:opacity-50"
          >
            {talkListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            {talkListening ? "Stop Listening" : "Start Listening"}
          </button>
          <button type="button" onClick={() => setMuted(!muted)} className="inline-flex items-center gap-2 text-xs text-slate-400">
            {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            {muted ? "Unmute playback" : "Mute playback"}
          </button>
          <button type="button" onClick={stopSpeaking} className="inline-flex items-center gap-2 text-xs text-slate-400">
            <CircleStop className="w-4 h-4" />
            Stop playback
          </button>
        </section>
      )}

      {mode === "call" && (
        <section className="rounded-2xl border border-slate-800 bg-slate-950 p-5 min-h-[520px] flex flex-col">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className={`w-2.5 h-2.5 rounded-full ${callState === "Listening" ? "bg-emerald-400 animate-pulse" : "bg-slate-600"}`} />
              <span className="text-sm font-semibold text-slate-200">{callState}</span>
            </div>
            <div className="font-mono text-sm text-slate-300">{formatSeconds(callSeconds)}</div>
          </div>

          <div className="flex-1 flex flex-col items-center justify-center gap-5">
            <div className="relative w-32 h-32 rounded-full border border-emerald-500/40 bg-emerald-500/10 flex items-center justify-center">
              <AudioLines className={`w-10 h-10 ${callState === "Listening" ? "text-emerald-300 animate-pulse" : "text-slate-500"}`} />
            </div>
            <div className="text-center">
              <div className="text-sm font-semibold text-slate-100">
                {assessment?.applianceName ?? "General Diagnostic"}
              </div>
              <div className="mt-1 text-xs text-slate-400">
                {callState === "Listening" ? "Listening for your next question" : callState}
              </div>
            </div>
            <div className="flex flex-wrap justify-center gap-2 max-w-3xl">
              {prompts.slice(0, 5).map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  disabled={isThinking}
                  onClick={() => void askCallPrompt(prompt)}
                  className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs text-emerald-200 disabled:opacity-50"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => {
                const next = !micMuted;
                setMicMuted(next);
                mediaRef.current?.getAudioTracks().forEach((track) => {
                  track.enabled = !next;
                });
              }}
              className="w-12 h-12 rounded-full border border-slate-700 bg-slate-900 text-slate-300 flex items-center justify-center"
              aria-label={micMuted ? "Unmute microphone" : "Mute microphone"}
            >
              {micMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
            </button>
            <button
              type="button"
              onClick={() => setMuted(!muted)}
              className="w-12 h-12 rounded-full border border-slate-700 bg-slate-900 text-slate-300 flex items-center justify-center"
              aria-label={muted ? "Unmute playback" : "Mute playback"}
            >
              {muted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
            </button>
            {callState === "Idle" || callState === "Ended" || callState === "Error" ? (
              <button
                type="button"
                onClick={() => void startCall()}
                className="w-14 h-14 rounded-full bg-emerald-500 text-slate-950 flex items-center justify-center"
                aria-label="Start call"
              >
                <Phone className="w-6 h-6" />
              </button>
            ) : (
              <button
                type="button"
                onClick={stopCall}
                className="w-14 h-14 rounded-full bg-rose-500 text-white flex items-center justify-center"
                aria-label="End call"
              >
                <PhoneOff className="w-6 h-6" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setDrawerOpen((value) => !value)}
              className="w-12 h-12 rounded-full border border-slate-700 bg-slate-900 text-slate-300 flex items-center justify-center"
              aria-label="Toggle transcript"
            >
              <ChevronDown className={`w-5 h-5 transition-transform ${drawerOpen ? "rotate-180" : ""}`} />
            </button>
          </div>

          {drawerOpen && (
            <div className="mt-4 max-h-44 overflow-y-auto rounded-xl border border-slate-800 bg-slate-900 p-3 space-y-2">
              {turns.filter((turn) => turn.mode === "call").map((turn) => (
                <div key={turn.id} className="text-xs text-slate-300 whitespace-pre-wrap">
                  <strong className="text-slate-100">{turn.role === "user" ? "You" : "Agent"}:</strong> {turn.content}
                </div>
              ))}
              {liveTranscript && <div className="text-xs text-slate-400">{liveTranscript}</div>}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
