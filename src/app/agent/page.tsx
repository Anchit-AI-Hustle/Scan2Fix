"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  AudioLines,
  ChevronDown,
  CircleStop,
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
    stopSpeaking,
    assessment,
  } = useAgent();
  const [input, setInput] = useState("");
  const [imageName, setImageName] = useState(() => {
    if (typeof sessionStorage === "undefined") return "";
    return sessionStorage.getItem("scan2fix-device-photo") ? "Device photo from scan" : "";
  });
  const [imageBase64, setImageBase64] = useState<string | undefined>(() => {
    if (typeof sessionStorage === "undefined") return undefined;
    const photo = sessionStorage.getItem("scan2fix-device-photo");
    if (photo) sessionStorage.removeItem("scan2fix-device-photo");
    return photo ?? undefined;
  });
  const [liveTranscript, setLiveTranscript] = useState("");
  const [permissionError, setPermissionError] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [micMuted, setMicMuted] = useState(false);
  const mediaRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recognitionRef = useRef<any>(null);

  useEffect(() => {
    if (callState !== "Listening" && callState !== "Speaking" && callState !== "Thinking") return;
    const timer = window.setInterval(() => setCallSeconds((value) => value + 1), 1000);
    return () => window.clearInterval(timer);
  }, [callState, setCallSeconds]);

  useEffect(() => {
    return () => {
      recognitionRef.current?.abort();
      recorderRef.current?.stop();
      mediaRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);


  const submit = async (message = input) => {
    const clean = message.trim();
    if (!clean) return;
    setInput("");
    setImageName("");
    try {
      await sendMessage(clean, mode, imageBase64);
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
    form.append("audio", blob, "recording.webm");
    const response = await fetch("/api/agent/transcribe", { method: "POST", body: form });
    const payload = await response.json().catch(() => null);
    if (!response.ok) throw new Error(payload?.message || "Audio transcription failed.");
    return typeof payload?.text === "string" ? payload.text : "";
  };

  const startTalk = async () => {
    stopSpeaking();
    setPermissionError(null);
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
        setLiveTranscript(transcript);
      };
      recognition.onend = () => {
        const transcript = liveTranscript.trim();
        if (transcript) void submit(transcript);
        setLiveTranscript("");
      };
      recognition.onerror = (event: any) => {
        setPermissionError(event.error === "not-allowed"
          ? "Microphone permission was denied."
          : "Speech recognition stopped. Try again.");
      };
      recognition.start();
      recognitionRef.current = recognition;
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaRef.current = stream;
      const recorder = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.push(event.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((track) => track.stop());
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
      window.setTimeout(() => {
        if (recorder.state !== "inactive") recorder.stop();
      }, 6000);
    } catch (caught) {
      setPermissionError(
        caught instanceof Error && /not allowed|permission/i.test(caught.message)
          ? "Microphone permission was denied."
          : "Microphone capture failed."
      );
    }
  };

  const startCall = async () => {
    stopSpeaking();
    setCallSeconds(0);
    setCallState("Connecting");
    setPermissionError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaRef.current = stream;
      setCallState("Listening");
      const recorder = new MediaRecorder(stream);
      recorderRef.current = recorder;
      let chunks: Blob[] = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.push(event.data);
      };
      recorder.onstop = async () => {
        if (chunks.length === 0) return;
        setCallState("Thinking");
        try {
          const transcript = await transcribeBlob(new Blob(chunks, { type: recorder.mimeType }));
          chunks = [];
          if (transcript.trim()) {
            setLiveTranscript((prev) => `${prev}${prev ? "\n" : ""}User: ${transcript}`);
            await sendMessage(transcript, "call");
            setCallState("Listening");
          } else {
            setCallState("Listening");
          }
        } catch (caught) {
          setCallState("Error");
          setPermissionError(caught instanceof Error ? caught.message : "Call audio failed.");
        }
      };
      recorder.start();
      const cycle = window.setInterval(() => {
        if (recorder.state !== "inactive") recorder.stop();
        window.setTimeout(() => {
          if (mediaRef.current?.active && recorder.state === "inactive") {
            chunks = [];
            recorder.start();
          }
        }, 300);
      }, 6000);
      (recorder as any).__cycle = cycle;
    } catch {
      setCallState("Error");
      setPermissionError("Microphone permission was denied or the call device is unavailable.");
    }
  };

  const stopCall = () => {
    const recorder = recorderRef.current as any;
    if (recorder?.__cycle) window.clearInterval(recorder.__cycle);
    if (recorder?.state !== "inactive") recorder?.stop();
    mediaRef.current?.getTracks().forEach((track) => track.stop());
    mediaRef.current = null;
    const userTurns = turns.filter((turn) => turn.mode === "call");
    const summary = userTurns.length
      ? `Conversation preserved with ${userTurns.length} call turns. Review the transcript and prioritize the most recent safety warnings.`
      : "No call conversation was recorded.";
    endCall(summary);
  };

  const reconnectCall = () => {
    setCallState("Idle");
  };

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
                {turn.content}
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
                  onClick={() => void submit(prompt)}
                  className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs text-emerald-200 hover:bg-emerald-500/20"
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
                <Mic className="w-4 h-4" />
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
              {liveTranscript || "Tap the microphone, speak, then stop to send."}
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 max-w-3xl">
            {prompts.slice(0, 5).map((prompt) => (
              <button
                key={prompt}
                type="button"
                onClick={() => void submit(prompt)}
                className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200"
              >
                {prompt}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => void startTalk()}
            disabled={isThinking}
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-5 py-3 text-sm font-bold text-slate-950 disabled:opacity-50"
          >
            <Mic className="w-4 h-4" />
            Start Listening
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
                  onClick={() => void sendMessage(prompt, "call")}
                  className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs text-emerald-200"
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
