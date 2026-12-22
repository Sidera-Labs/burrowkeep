import { useCallback, useEffect, useRef, useState } from 'react';
import { api, type MediaRow } from './api.ts';
import {
  clearSessionTimers,
  elapsedRecordingSeconds,
  recorderCanRequest,
  recorderCanStart,
  recorderCompletionOwns,
  releaseSessionTracks,
  requestRecorderStop,
  voiceCanRecord,
  voiceExtension,
  voiceMimeType,
  type RecordingSession,
} from './voice-recorder.ts';

/**
 * ONE RECORDER, for anything in the house that wants a voice.
 *
 * The Owlery wrote this first, inline, inside a 3,000-line screen (its letters
 * cap at 60 s). A story caps at five minutes (`server/modules/stories`), and the
 * merge plan is explicit that a third copy is not acceptable — so the machine
 * that makes recording safe (`voice-recorder.ts`) is shared, and this hook is
 * the React skin over it: microphone, MIME choice, the hard stop, and the
 * upload that turns a take into a `media` row plus the length actually spoken.
 *
 * Why the length is measured here: the browser is the only thing that knows how
 * long the teller spoke, and the server refuses a voice without a length, so a
 * half-written row can never exist.
 *
 * The generation rules are the Owlery's, unchanged: a stop from an abandoned
 * take can neither upload over nor clear the take that replaced it, and
 * unmounting discards without uploading.
 */

export type VoiceNoteState = 'idle' | 'recording' | 'saving' | 'ready';

export type VoiceNote = {
  state: VoiceNoteState;
  /** Seconds recorded so far, while recording. */
  seconds: number;
  /** After a successful stop: the uploaded recording. */
  media: MediaRow | null;
  /** The length actually recorded, for the row that references it. */
  duration: number | null;
  error: string | null;
  /** False on a device with no recorder (an old browser, a locked-down WebView). */
  supported: boolean;
  /** The microphone has been asked for and has not answered yet. */
  requesting: boolean;
  /** A take is uploading. */
  uploading: boolean;
  start: () => Promise<void>;
  stop: () => Promise<void>;
  /** Throw the current take away (or clear the finished one). */
  discard: () => Promise<void>;
};

export type VoiceNoteOptions = {
  /** This module's ceiling. The server enforces the same number. */
  maxSeconds?: number;
  /** Wording for the two failures the house can actually do something about. */
  noMicrophoneMessage?: string;
  uploadFailedMessage?: string;
};

export function useVoiceNote(options: VoiceNoteOptions = {}): VoiceNote {
  const {
    maxSeconds = 300,
    noMicrophoneMessage = 'The microphone was not allowed.',
    uploadFailedMessage = 'The recording did not go.',
  } = options;

  const [state, setState] = useState<VoiceNoteState>('idle');
  const [seconds, setSeconds] = useState(0);
  const [media, setMedia] = useState<MediaRow | null>(null);
  const [duration, setDuration] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [requesting, setRequesting] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [supported] = useState(voiceCanRecord);

  const sessionRef = useRef<RecordingSession | null>(null);
  const startingRef = useRef(false);
  const uploadingRef = useRef(false);
  const generationRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      generationRef.current += 1;
      startingRef.current = false;
      uploadingRef.current = false;
      const session = sessionRef.current;
      sessionRef.current = null;
      if (!session) return;
      // Unmounting is a discard: nothing is uploaded from a screen that is gone.
      session.lifecycle = requestRecorderStop(session.lifecycle, true).lifecycle;
      clearSessionTimers(session);
      if (session.recorder.state !== 'inactive') session.recorder.stop();
      releaseSessionTracks(session);
    };
  }, []);

  const finish = useCallback(async (session: RecordingSession) => {
    if (session.finalized) return;
    session.finalized = true;

    const generation = session.lifecycle.generation;
    const spoken = elapsedRecordingSeconds(session, maxSeconds);
    const chunks = [...session.chunks];
    session.chunks = [];
    clearSessionTimers(session);
    releaseSessionTracks(session);

    const activeGeneration = sessionRef.current?.lifecycle.generation ?? null;
    const ownsActiveCapture = recorderCompletionOwns(activeGeneration, generation);
    if (ownsActiveCapture) sessionRef.current = null;
    if (mountedRef.current && ownsActiveCapture) {
      setState('idle');
      setSeconds(spoken);
    }
    if (!ownsActiveCapture || session.lifecycle.discarded || !mountedRef.current) return;
    if (chunks.length === 0) {
      setError(uploadFailedMessage);
      return;
    }

    const mime = session.recorder.mimeType || chunks.find((chunk) => chunk.type)?.type || 'audio/webm';
    const file = new File(chunks, `voice-${Date.now()}.${voiceExtension(mime)}`, { type: mime });

    uploadingRef.current = true;
    setUploading(true);
    setState('saving');
    try {
      const uploaded = await api.uploadMedia(file);
      if (mountedRef.current && recorderCompletionOwns(generationRef.current, generation)) {
        setMedia(uploaded);
        setDuration(spoken);
        setState('ready');
      }
    } catch (failure) {
      if (mountedRef.current && recorderCompletionOwns(generationRef.current, generation)) {
        setState('idle');
        setError(failure instanceof Error ? failure.message : uploadFailedMessage);
      }
    } finally {
      if (recorderCompletionOwns(generationRef.current, generation)) uploadingRef.current = false;
      if (mountedRef.current && recorderCompletionOwns(generationRef.current, generation)) {
        setUploading(false);
      }
    }
  }, [maxSeconds, uploadFailedMessage]);

  const stop = useCallback(async () => {
    const session = sessionRef.current;
    if (!session) return;
    const asked = requestRecorderStop(session.lifecycle, false);
    session.lifecycle = asked.lifecycle;
    clearSessionTimers(session);
    if (!asked.shouldStop) return;
    if (session.recorder.state !== 'inactive') session.recorder.stop();
    else await finish(session);
  }, [finish]);

  const discard = useCallback(async () => {
    const session = sessionRef.current;
    if (!session) {
      // Nothing in flight: clear the finished take so the next one starts clean.
      generationRef.current += 1;
      uploadingRef.current = false;
      setMedia(null);
      setDuration(null);
      setSeconds(0);
      setError(null);
      setUploading(false);
      setState('idle');
      return;
    }
    const asked = requestRecorderStop(session.lifecycle, true);
    session.lifecycle = asked.lifecycle;
    clearSessionTimers(session);
    setMedia(null);
    setDuration(null);
    setSeconds(0);
    if (!asked.shouldStop) return;
    if (session.recorder.state !== 'inactive') session.recorder.stop();
    else await finish(session);
  }, [finish]);

  const start = useCallback(async () => {
    if (!supported || !recorderCanRequest(startingRef.current, uploadingRef.current, sessionRef.current?.lifecycle ?? null)) {
      return;
    }
    startingRef.current = true;
    setRequesting(true);
    setError(null);
    setMedia(null);
    setDuration(null);
    const generation = generationRef.current + 1;
    generationRef.current = generation;

    let stream: MediaStream | null = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (
        !mountedRef.current
        || !recorderCompletionOwns(generationRef.current, generation)
        || !recorderCanStart(sessionRef.current?.lifecycle ?? null)
      ) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      const mimeType = voiceMimeType();
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      const session: RecordingSession = {
        lifecycle: { generation, phase: 'recording', discarded: false },
        recorder,
        stream,
        chunks: [],
        interval: null,
        hardStop: null,
        startedAt: Date.now(),
        finalized: false,
      };
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) session.chunks.push(event.data);
      };
      recorder.onerror = () => {
        if (mountedRef.current) setError(uploadFailedMessage);
        void discard();
      };
      recorder.onstop = () => void finish(session);

      recorder.start();
      sessionRef.current = session;
      setState('recording');
      setSeconds(0);
      session.interval = setInterval(() => {
        if (mountedRef.current) setSeconds(elapsedRecordingSeconds(session, maxSeconds));
      }, 250);
      // The ceiling, twice: a throttled tab can miss the tick above.
      session.hardStop = setTimeout(() => void stop(), maxSeconds * 1000);
    } catch {
      stream?.getTracks().forEach((track) => track.stop());
      if (mountedRef.current) {
        setState('idle');
        setError(noMicrophoneMessage);
      }
    } finally {
      startingRef.current = false;
      if (mountedRef.current) setRequesting(false);
    }
  }, [discard, finish, maxSeconds, noMicrophoneMessage, stop, supported, uploadFailedMessage]);

  return {
    state, seconds, media, duration, error, supported, requesting, uploading, start, stop, discard,
  };
}
