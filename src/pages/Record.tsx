import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  CircleAlert,
  Keyboard,
  Landmark,
  LoaderCircle,
  Mic,
  MicOff,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import { api, errorMessage } from '../api';
import { useAuth } from '../context/AuthContext';
import type { Category, Draft, ExtractResponse, MissedData, Transaction } from '../types';
import { clearDraft, draftEntryFromExtracted, saveDraft } from '../utils/draft';
import { formatINR } from '../utils/format';

type Mode = 'voice' | 'typed';
type Phase = 'starting' | 'recording' | 'transcribing' | 'extracting' | 'error';

interface SpeechAlternative {
  transcript: string;
}
interface SpeechResult {
  0: SpeechAlternative;
  isFinal: boolean;
  length: number;
}
interface SpeechResultList {
  length: number;
  [index: number]: SpeechResult;
}
interface SpeechEvent {
  resultIndex: number;
  results: SpeechResultList;
}
interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechEvent) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}
type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

declare global {
  interface Window {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  }
}

function getRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}

function pickMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
  for (const type of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(type)) return type;
    } catch {
      // Keep trying.
    }
  }
  return '';
}

function extensionForMime(mime: string): string {
  const base = mime.toLowerCase();
  if (base.includes('mp4')) return 'm4a';
  if (base.includes('ogg')) return 'ogg';
  if (base.includes('mpeg')) return 'mp3';
  if (base.includes('wav')) return 'wav';
  return 'webm';
}

function micErrorMessage(err: unknown): string {
  const name = err instanceof DOMException ? err.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'Microphone permission is blocked. Allow the mic in your browser, or type instead.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'No microphone was found on this device. You can type instead.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'Your microphone is busy in another app. Close it and try again, or type instead.';
  }
  return 'The microphone could not start. You can type instead.';
}

function formatSeconds(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `0:${String(s).padStart(2, '0')}`;
}

function isAbortError(err: unknown): boolean {
  return err instanceof DOMException && err.name === 'AbortError';
}

export default function Record() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user } = useAuth();
  const language = user?.language || 'en';
  const txnParam = searchParams.get('txn');
  const typedParam = searchParams.get('typed') === '1';
  const sourceTxnId = txnParam && /^\d+$/.test(txnParam) ? Number(txnParam) : null;

  const [mode, setMode] = useState<Mode>(typedParam ? 'typed' : 'voice');
  const initialModeRef = useRef<Mode>(mode);
  const [phase, setPhase] = useState<Phase>('starting');
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [finalTranscript, setFinalTranscript] = useState('');
  const [livePreview, setLivePreview] = useState('');
  const [typedText, setTypedText] = useState('');
  const [typedBusy, setTypedBusy] = useState(false);
  const [sourceTxn, setSourceTxn] = useState<Transaction | null>(null);
  const [level, setLevel] = useState(0);

  const mountedRef = useRef(true);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const startedAtRef = useRef<number>(0);
  const cancelledRef = useRef(false);
  const finishingRef = useRef(false);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const sourceTxnRef = useRef<Transaction | null>(null);
  const mimeRef = useRef('');
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const languageRef = useRef(language);
  languageRef.current = language;
  const audioCtxRef = useRef<AudioContext | null>(null);
  const levelTimerRef = useRef<number | null>(null);
  const meterActiveRef = useRef(false);
  const heardVoiceRef = useRef(false);

  // Look up the bank debit when the user came from Missed → Voice note.
  useEffect(() => {
    if (!sourceTxnId) return;
    let alive = true;
    api<MissedData>('/api/transactions/missed')
      .then((data) => {
        if (!alive) return;
        const all = [...data.unmatched, ...data.uncertain.map((u) => u.transaction)];
        const found = all.find((t) => t.id === sourceTxnId) || null;
        sourceTxnRef.current = found;
        if (mountedRef.current) setSourceTxn(found);
      })
      .catch(() => {
        // Recording still works without the bank context.
      });
    return () => {
      alive = false;
    };
  }, [sourceTxnId]);

  useEffect(() => {
    if (mode === 'typed') {
      const id = window.setTimeout(() => textareaRef.current?.focus(), 60);
      return () => window.clearTimeout(id);
    }
    return undefined;
  }, [mode]);

  useEffect(() => {
    mountedRef.current = true;
    // A new note must never show entries from an older, unfinished note.
    if (!sourceTxnId) clearDraft();
    if (initialModeRef.current === 'voice') void startRecording();
    return () => {
      mountedRef.current = false;
      cancelledRef.current = true;
      if (timerRef.current !== null) window.clearInterval(timerRef.current);
      stopListeningMeter();
      stopPreview();
      abortRef.current?.abort();
      const rec = recorderRef.current;
      if (rec && rec.state !== 'inactive') {
        try {
          rec.stop();
        } catch {
          // Ignore.
        }
      }
      releaseStream();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // RMS above this level counts as a real voice. Quiet room noise stays below it.
  // Kept low so soft speech is not blocked. A false pass only sends a clip that
  // Sarvam rejects as empty, while a false block stops a real note.
  const SPEECH_RMS = 0.006;

  function stopListeningMeter() {
    if (levelTimerRef.current !== null) {
      window.clearInterval(levelTimerRef.current);
      levelTimerRef.current = null;
    }
    const ctx = audioCtxRef.current;
    audioCtxRef.current = null;
    if (ctx) {
      try {
        void ctx.close();
      } catch {
        // Ignore.
      }
    }
    meterActiveRef.current = false;
    if (mountedRef.current) setLevel(0);
  }

  /** Watches the mic stream so the screen shows the mic is really hearing the user. */
  function startListeningMeter(stream: MediaStream) {
    stopListeningMeter();
    heardVoiceRef.current = false;
    try {
      const Ctor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      const ctx = new Ctor();
      audioCtxRef.current = ctx;
      if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      analyser.smoothingTimeConstant = 0.4;
      source.connect(analyser);
      const samples = new Float32Array(analyser.fftSize);
      meterActiveRef.current = true;
      levelTimerRef.current = window.setInterval(() => {
        analyser.getFloatTimeDomainData(samples);
        let sum = 0;
        for (let i = 0; i < samples.length; i += 1) sum += samples[i] * samples[i];
        const rms = Math.sqrt(sum / samples.length);
        if (rms >= SPEECH_RMS) heardVoiceRef.current = true;
        if (mountedRef.current) setLevel(Math.min(1, rms / 0.12));
      }, 80);
    } catch {
      // The meter is optional. Recording still works without it.
      meterActiveRef.current = false;
    }
  }

  function releaseStream() {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // Ignore.
        }
      });
      streamRef.current = null;
    }
  }

  function stopPreview() {
    const recognition = recognitionRef.current;
    recognitionRef.current = null;
    if (recognition) {
      recognition.onresult = null;
      recognition.onerror = null;
      recognition.onend = null;
      try {
        recognition.abort();
      } catch {
        // Ignore.
      }
    }
  }

  function startPreview() {
    const Ctor = getRecognitionCtor();
    if (!Ctor) return;
    try {
      const recognition = new Ctor();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang = languageRef.current === 'te' ? 'te-IN' : languageRef.current === 'hi' ? 'hi-IN' : 'en-IN';
      recognition.onresult = (event) => {
        let text = '';
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const result = event.results[i];
          text += `${result[0]?.transcript || ''} `;
        }
        if (mountedRef.current) setLivePreview(text.replace(/\s+/g, ' ').trim().slice(0, 320));
      };
      recognition.onerror = () => {
        // The live preview is optional. Sarvam still transcribes the clip after stop.
      };
      recognition.onend = () => {
        if (recognitionRef.current === recognition) recognitionRef.current = null;
      };
      recognition.start();
      recognitionRef.current = recognition;
    } catch {
      // Live preview is best-effort only.
    }
  }

  function clearTimer() {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }

  async function startRecording() {
    if (!mountedRef.current) return;
    setError(null);
    setFinalTranscript('');
    setLivePreview('');
    setElapsed(0);
    setLevel(0);
    heardVoiceRef.current = false;
    cancelledRef.current = false;
    finishingRef.current = false;
    chunksRef.current = [];
    stopListeningMeter();
    stopPreview();
    releaseStream();

    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setPhase('error');
      setError('Voice recording is not supported in this browser. You can type instead.');
      return;
    }

    setPhase('starting');
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
    } catch (err) {
      if (!mountedRef.current) return;
      setPhase('error');
      setError(micErrorMessage(err));
      return;
    }

    if (!mountedRef.current || cancelledRef.current) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }
    streamRef.current = stream;

    const preferredMime = pickMimeType();
    let recorder: MediaRecorder;
    try {
      recorder = preferredMime ? new MediaRecorder(stream, { mimeType: preferredMime }) : new MediaRecorder(stream);
      mimeRef.current = preferredMime || recorder.mimeType || 'audio/webm';
    } catch {
      try {
        recorder = new MediaRecorder(stream);
        mimeRef.current = recorder.mimeType || 'audio/webm';
      } catch {
        releaseStream();
        setPhase('error');
        setError('Voice recording could not start on this browser. You can type instead.');
        return;
      }
    }
    recorderRef.current = recorder;

    recorder.ondataavailable = (event) => {
      if (event.data && event.data.size > 0) chunksRef.current.push(event.data);
    };
    recorder.onerror = () => {
      if (!mountedRef.current) return;
      clearTimer();
      stopListeningMeter();
      stopPreview();
      releaseStream();
      recorderRef.current = null;
      setPhase('error');
      setError('The recording stopped unexpectedly. Try again, or type instead.');
    };
    recorder.onstop = () => {
      void handleRecorderStop();
    };

    try {
      recorder.start(250);
    } catch {
      releaseStream();
      recorderRef.current = null;
      setPhase('error');
      setError('Voice recording could not start. Try again, or type instead.');
      return;
    }

    startedAtRef.current = Date.now();
    setPhase('recording');
    startListeningMeter(stream);
    startPreview();
    timerRef.current = window.setInterval(() => {
      if (!mountedRef.current) return;
      const seconds = (Date.now() - startedAtRef.current) / 1000;
      setElapsed(Math.min(30, seconds));
      if (seconds >= 30) stopRecording();
    }, 100);
  }

  async function handleRecorderStop() {
    const chunks = chunksRef.current;
    chunksRef.current = [];
    const mime = mimeRef.current || recorderRef.current?.mimeType || 'audio/webm';
    const meterWasActive = meterActiveRef.current;
    const heardVoice = heardVoiceRef.current;
    clearTimer();
    stopListeningMeter();
    stopPreview();
    releaseStream();
    recorderRef.current = null;

    if (cancelledRef.current || !mountedRef.current) return;
    if (!chunks.length) {
      finishingRef.current = false;
      setPhase('error');
      setError('That clip was empty. Try again, or type instead.');
      return;
    }
    if (meterWasActive && !heardVoice) {
      // Do not send silence to the speech service: it can make up words.
      finishingRef.current = false;
      setPhase('error');
      setError('I did not hear your voice. Check that the mic is on and not muted, then try again. You can also type instead.');
      return;
    }
    const blob = new Blob(chunks, { type: mime.split(';')[0] || 'audio/webm' });
    finishingRef.current = false;
    await processAudio(blob, mime);
  }

  async function processAudio(blob: Blob, mime: string) {
    setError(null);
    setPhase('transcribing');
    const controller = new AbortController();
    abortRef.current?.abort();
    abortRef.current = controller;

    try {
      const form = new FormData();
      form.append('audio', blob, `voice-note.${extensionForMime(mime)}`);
      const result = await api<{ transcript: string }>('/api/voice/transcribe', {
        method: 'POST',
        body: form,
        signal: controller.signal,
      });
      if (!mountedRef.current || cancelledRef.current) return;
      setFinalTranscript(result.transcript);
      setLivePreview('');
      setPhase('extracting');
      await runExtraction(result.transcript, false, controller.signal);
    } catch (err) {
      if (isAbortError(err) || cancelledRef.current || !mountedRef.current) return;
      setPhase('error');
      setError(errorMessage(err));
    }
  }

  async function runExtraction(text: string, typed: boolean, existingSignal?: AbortSignal) {
    const controller = existingSignal ? null : new AbortController();
    if (controller) {
      abortRef.current?.abort();
      abortRef.current = controller;
    }
    const signal = existingSignal || controller?.signal;
    if (typed) {
      setError(null);
      setTypedBusy(true);
    }
    try {
      const [result, cats] = await Promise.all([
        api<ExtractResponse>('/api/voice/extract', {
          method: 'POST',
          json: { text, language: languageRef.current, defaultDate: sourceTxnRef.current?.date ?? null },
          signal,
        }),
        api<{ categories: Category[] }>('/api/categories', { signal }),
      ]);
      if (!mountedRef.current || cancelledRef.current) return;

      const draft: Draft = {
        entries: result.entries.map((entry) => draftEntryFromExtracted(entry, cats.categories)),
        transcript: text,
        followUp: result.follow_up,
        notice: result.notice,
        mode: result.mode,
        sourceTxn: sourceTxnRef.current,
        origin: sourceTxnRef.current ? 'bank' : typed ? 'typed' : 'voice',
        typed,
      };
      saveDraft(draft);
      navigate('/confirm', { replace: true });
    } catch (err) {
      if (isAbortError(err) || cancelledRef.current || !mountedRef.current) return;
      if (typed) {
        setError(errorMessage(err));
        setTypedBusy(false);
      } else {
        setPhase('error');
        setError(errorMessage(err));
      }
    }
  }

  function stopRecording() {
    if (finishingRef.current) return;
    finishingRef.current = true;
    clearTimer();
    stopPreview();
    const rec = recorderRef.current;
    if (rec && rec.state !== 'inactive') {
      setPhase('transcribing');
      try {
        rec.stop();
      } catch {
        finishingRef.current = false;
        releaseStream();
        setPhase('error');
        setError('The recording could not be finished. Try again, or type instead.');
      }
    } else {
      finishingRef.current = false;
    }
  }

  function releaseMedia() {
    cancelledRef.current = true;
    finishingRef.current = false;
    clearTimer();
    stopListeningMeter();
    stopPreview();
    abortRef.current?.abort();
    abortRef.current = null;
    const rec = recorderRef.current;
    recorderRef.current = null;
    if (rec && rec.state !== 'inactive') {
      try {
        rec.stop();
      } catch {
        // Ignore.
      }
    }
    releaseStream();
    chunksRef.current = [];
  }

  function cancel() {
    releaseMedia();
    navigate(sourceTxnId ? '/missed' : '/', { replace: true });
  }

  function switchToTyped() {
    releaseMedia();
    cancelledRef.current = false;
    setMode('typed');
    setError(null);
    setLivePreview('');
    setFinalTranscript('');
  }

  function switchToVoice() {
    setMode('voice');
    setError(null);
    void startRecording();
  }

  const submitTyped = async (e: FormEvent) => {
    e.preventDefault();
    const text = typedText.trim();
    if (!text || typedBusy) return;
    cancelledRef.current = false;
    setFinalTranscript(text);
    await runExtraction(text, true);
  };

  const isWorking = phase === 'transcribing' || phase === 'extracting';
  const showTimer = phase === 'starting' || phase === 'recording';
  const transcriptText = finalTranscript || livePreview;
  // Latched: stays true after the first voice frame, so short pauses do not flicker the hint.
  const hearing = heardVoiceRef.current;

  return (
    <div className="screen-frame record-screen">
      <header className="screen-top">
        <button type="button" className="icon-btn" onClick={cancel} aria-label="Cancel">
          <ArrowLeft size={21} />
        </button>
        <span className="screen-top-title">
          {mode === 'typed' ? 'Type an expense' : sourceTxnId ? 'Voice note for bank debit' : 'New voice note'}
        </span>
        <span className="top-spacer" />
      </header>

      <div className="record-body">
        {sourceTxn && (
          <div className="bank-context">
            <Landmark size={17} aria-hidden />
            <span>
              For bank debit <strong>{formatINR(sourceTxn.amount)}</strong> · {sourceTxn.description}
            </span>
          </div>
        )}

        {mode === 'voice' ? (
          <>
            <div className={`record-stage phase-${phase}`}>
              <div className={`record-orb ${phase === 'recording' ? 'is-listening' : ''}`} aria-hidden>
                {phase === 'recording' ? (
                  <Mic size={46} strokeWidth={2.3} />
                ) : phase === 'starting' ? (
                  <Mic size={46} strokeWidth={2.3} />
                ) : phase === 'transcribing' ? (
                  <LoaderCircle size={44} className="spin" />
                ) : phase === 'extracting' ? (
                  <Sparkles size={42} />
                ) : (
                  <MicOff size={42} />
                )}
                {phase === 'recording' && (
                  <>
                    <span className="sound-ring ring-a" />
                    <span className="sound-ring ring-b" />
                    <span className="sound-ring ring-c" />
                  </>
                )}
              </div>

              <div className="wave-bars" aria-hidden>
                {Array.from({ length: 9 }).map((_, i) => (
                  <span key={i} style={{ animationDelay: `${i * 0.09}s` }} />
                ))}
              </div>

              {showTimer ? (
                <div className="timer-block">
                  <div className="timer-row">
                    <span className={`timer-value ${elapsed >= 25 ? 'is-near' : ''}`}>
                      {formatSeconds(elapsed)} <small>/ 0:30</small>
                    </span>
                    <span className="timer-hint">
                      {phase === 'starting'
                        ? 'Starting mic…'
                        : hearing
                          ? 'Hearing you'
                          : 'Listening — speak now'}
                    </span>
                  </div>
                  <div className="timer-track" aria-hidden>
                    <span style={{ width: `${Math.min(100, (elapsed / 30) * 100)}%` }} />
                  </div>
                  <div className={`mic-meter ${hearing ? 'is-hearing' : ''}`} aria-hidden>
                    <span style={{ width: `${Math.round(Math.max(0.04, Math.min(1, level)) * 100)}%` }} />
                  </div>
                </div>
              ) : (
                <p className="stage-status" aria-live="polite">
                  {phase === 'transcribing'
                    ? 'Writing down your words…'
                    : phase === 'extracting'
                      ? 'Sorting your expenses…'
                      : error
                        ? 'The mic needs a little help.'
                        : ''}
                </p>
              )}
            </div>

            <section className="transcript-card" aria-live="polite">
              <div className="transcript-head">
                <span className="transcript-label">
                  <span className={`live-dot ${phase === 'recording' ? 'is-live' : ''}`} aria-hidden />
                  {finalTranscript ? 'Transcript' : 'Live transcript'}
                </span>
                {livePreview && !finalTranscript && <span className="transcript-tag">Preview</span>}
              </div>
              {transcriptText ? (
                <p className={`transcript-text ${!finalTranscript ? 'is-preview' : ''}`}>
                  {transcriptText}
                  {phase === 'transcribing' && <span className="typing-dots" aria-hidden>…</span>}
                </p>
              ) : (
                <p className="transcript-placeholder">
                  {phase === 'recording'
                    ? hearing
                      ? 'I can hear you. Keep speaking.'
                      : 'Listening… speak now.'
                    : phase === 'starting'
                      ? 'Waking up the mic…'
                      : phase === 'transcribing'
                        ? 'Writing it down…'
                        : phase === 'extracting'
                          ? 'Reading your note…'
                          : 'Say something like “120 on auto and 80 on chai”.'}
                </p>
              )}
              <p className="transcript-note">
                {livePreview && !finalTranscript && phase === 'recording'
                  ? 'Live preview from your browser. Sarvam Saaras writes the final transcript.'
                  : 'Final transcript by Sarvam Saaras. The audio clip is never saved.'}
              </p>
            </section>

            {phase === 'error' && error && (
              <div className="inline-error" role="alert">
                <CircleAlert size={19} aria-hidden />
                <span>{error}</span>
              </div>
            )}

            <div className="record-controls">
              {phase === 'recording' && (
                <button type="button" className="btn btn-stop btn-xl btn-full" onClick={stopRecording}>
                  <Square size={18} fill="currentColor" aria-hidden /> Stop &amp; read
                </button>
              )}
              {phase === 'starting' && (
                <button type="button" className="btn btn-stop btn-xl btn-full" disabled>
                  <LoaderCircle size={19} className="spin" aria-hidden /> Starting…
                </button>
              )}
              {isWorking && (
                <div className="processing-row" role="status">
                  <LoaderCircle size={18} className="spin" aria-hidden />
                  {phase === 'transcribing' ? 'Transcribing with Sarvam Saaras v3…' : 'Finding your expenses…'}
                </div>
              )}
              {phase === 'error' && (
                <button type="button" className="btn btn-primary btn-xl btn-full" onClick={() => void startRecording()}>
                  <Mic size={19} aria-hidden /> Try voice again
                </button>
              )}

              <div className="record-links">
                {(phase === 'recording' || phase === 'starting' || phase === 'error') && (
                  <button type="button" className="btn btn-ghost" onClick={switchToTyped}>
                    <Keyboard size={18} aria-hidden /> Type instead
                  </button>
                )}
                <button type="button" className="btn btn-ghost" onClick={cancel}>
                  <X size={18} aria-hidden /> Cancel
                </button>
              </div>
              <p className="limit-note">Clips stop by themselves at 30 seconds.</p>
            </div>
          </>
        ) : (
          <form className="typed-panel" onSubmit={submitTyped}>
            <div className="typed-head">
              <span className="typed-icon" aria-hidden>
                <Keyboard size={24} />
              </span>
              <div>
                <h1>Say it your way, in writing.</h1>
                <p>English, Telugu, Hindi or a mix. One sentence can hold more than one expense.</p>
              </div>
            </div>

            <label className="field">
              <span className="field-label">Your expense note</span>
              <textarea
                ref={textareaRef}
                className="textarea type-area"
                rows={5}
                placeholder="e.g. I spent 120 on auto and 80 on chai"
                value={typedText}
                onChange={(e) => setTypedText(e.target.value)}
                maxLength={2000}
                disabled={typedBusy}
              />
            </label>
            <p className="field-hint">
              Add words like “yesterday”, “cash”, “UPI” or “card” if you like. We never guess a missing amount.
            </p>

            {error && (
              <div className="inline-error" role="alert">
                <CircleAlert size={19} aria-hidden />
                <span>{error}</span>
              </div>
            )}

            <div className="record-controls">
              <button type="submit" className="btn btn-primary btn-xl btn-full" disabled={typedBusy || !typedText.trim()}>
                {typedBusy ? <LoaderCircle size={19} className="spin" aria-hidden /> : <Sparkles size={19} aria-hidden />}
                {typedBusy ? 'Reading your note…' : 'Read my note'}
              </button>
              <div className="record-links">
                <button type="button" className="btn btn-ghost" onClick={switchToVoice} disabled={typedBusy}>
                  <Mic size={18} aria-hidden /> Use voice instead
                </button>
                <button type="button" className="btn btn-ghost" onClick={cancel} disabled={typedBusy}>
                  <X size={18} aria-hidden /> Cancel
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
