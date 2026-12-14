import { useEffect, useRef, useState } from "react";
import { Mic, Square, Trash2 } from "lucide-react";

const LIMIT_MS = 60_000;
const MAX_BYTES = 2 * 1024 * 1024;
const button = "inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-neutral-300 px-3 text-sm font-semibold hover:bg-neutral-100 disabled:opacity-50";
type Props = { note: File | null; onChange: (note: File | null) => void; onRecording: (busy: boolean) => void; disabled: boolean };

export default function ReviewVoiceRecorder({ note, onChange, onRecording, disabled }: Props) {
  const [stage, setStage] = useState<"idle" | "access" | "recording" | "finishing">("idle");
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState("");
  const stream = useRef<MediaStream | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const deadline = useRef<number | undefined>(undefined);
  const ticker = useRef<number | undefined>(undefined);
  const active = useRef(false);
  const attempt = useRef(0);
  const supported = typeof MediaRecorder !== "undefined" && !!navigator.mediaDevices?.getUserMedia;
  const stopTracks = () => { stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null; };
  const clearTimers = () => { window.clearTimeout(deadline.current); window.clearInterval(ticker.current); };

  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      attempt.current++;
      clearTimers();
      if (recorder.current?.state === "recording") recorder.current.stop();
      stopTracks();
      onRecording(false);
    };
  }, [onRecording]);

  useEffect(() => {
    if (!note) { setPreview(""); return; }
    const url = URL.createObjectURL(note);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [note]);

  function finish() {
    clearTimers();
    if (recorder.current?.state === "recording") {
      setStage("finishing");
      recorder.current.stop();
      stopTracks();
    }
  }
  async function start() {
    if (disabled || !supported || stage !== "idle") return;
    const ticket = ++attempt.current;
    setError(""); setElapsed(0); setStage("access"); onRecording(true);
    let input: MediaStream | undefined;
    try {
      input = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      if (!active.current || ticket !== attempt.current) { input.getTracks().forEach((track) => track.stop()); return; }
      stream.current = input;
      const mime = ["audio/mp4", "audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus"].find((type) => MediaRecorder.isTypeSupported(type));
      const chunks: Blob[] = [];
      let recordingBytes = 0, failed = false;
      const recording = new MediaRecorder(input, { audioBitsPerSecond: 32000, ...(mime ? { mimeType: mime } : {}) });
      recorder.current = recording;
      recording.ondataavailable = (event) => {
        recordingBytes += event.data.size;
        if (recordingBytes > MAX_BYTES) {
          failed = true;
          chunks.length = 0;
          if (recording.state === "recording") finish();
        } else if (!failed && event.data.size) chunks.push(event.data);
      };
      recording.onerror = () => {
        failed = true; clearTimers(); stopTracks();
        if (active.current && ticket === attempt.current) {
          setStage("idle"); onRecording(false); setError("The recording stopped. Try again or type your feedback.");
        }
      };
      recording.onstop = () => {
        clearTimers(); stopTracks(); recorder.current = null;
        if (!active.current || ticket !== attempt.current) return;
        setStage("idle"); onRecording(false);
        const type = (recording.mimeType || chunks[0]?.type || "").split(";")[0].toLowerCase();
        const ext = /mp4|m4a/.test(type) ? "m4a" : /webm/.test(type) ? "webm" : /ogg/.test(type) ? "ogg" : "";
        const blob = new Blob(chunks, { type });
        if (failed || !blob.size || blob.size > MAX_BYTES || !ext) { setError("This recording couldn’t be attached. Try a shorter note or type your feedback."); return; }
        onChange(new File([blob], "voice-note." + ext, { type }));
      };
      const started = Date.now();
      recording.start(1000);
      setStage("recording");
      ticker.current = window.setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 250);
      deadline.current = window.setTimeout(finish, LIMIT_MS);
    } catch {
      input?.getTracks().forEach((track) => track.stop()); stopTracks();
      if (active.current && ticket === attempt.current) {
        setStage("idle"); onRecording(false);
        setError("Couldn’t use the microphone. Check the browser’s microphone permission or type your feedback.");
      }
    }
  }

  return (
    <div className="mt-3 rounded-xl border border-neutral-200 p-3">
      <p className="text-sm font-semibold">Or send a voice note</p>
      <p className="mt-0.5 text-xs text-neutral-600">Up to one minute. Only the team can listen.</p>
      {note && preview ? <div className="mt-2 grid min-w-0 gap-2">
        <audio aria-label="Listen to your recording" src={preview} controls preload="metadata" className="w-full max-w-full" />
        <button type="button" disabled={disabled} onClick={() => { onChange(null); setError(""); }} className={button + " justify-self-start"}><Trash2 aria-hidden="true" className="size-4" /> Remove recording</button>
      </div> : supported ? <div className="mt-2 flex flex-wrap items-center gap-2">
        {stage === "recording" ? <>
          <button type="button" onClick={finish} className={button}><Square aria-hidden="true" className="size-4" /> Stop recording</button>
          <span role="status" className="text-xs text-neutral-600">Recording · 0:{String(Math.min(elapsed, 59)).padStart(2, "0")}</span>
        </> : <button type="button" disabled={disabled || stage !== "idle"} onClick={() => void start()} className={button}><Mic aria-hidden="true" className="size-4" /> {stage === "access" ? "Allow microphone…" : stage === "finishing" ? "Preparing…" : "Record voice note"}</button>}
      </div> : <p className="mt-2 text-xs text-neutral-600">Recording isn’t available in this browser. You can still type your feedback.</p>}
      {error && <p role="alert" className="mt-2 text-xs text-danger">{error}</p>}
    </div>
  );
}
