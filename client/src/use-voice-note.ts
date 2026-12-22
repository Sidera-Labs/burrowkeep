import { useCallback, useEffect, useRef, useState } from 'react';
import { api, type MediaRow } from './api.ts';

/**
 * ONE RECORDER, for anything in the house that wants a voice.
 *
 * The Owlery grew the first one inline (its letters cap at 60 s); a story caps at
 * five minutes (`server/modules/stories`), and the merge plan is explicit that a
 * third copy is not acceptable. This hook is the shared one: it owns the
 * microphone, the MIME choice, the hard stop and the upload, and hands back a
 * `media` row and the length that was actually recorded.
 *
 * Why `seconds` is measured here and not on the server: the browser is the only
 * thing that knows how long the teller spoke, and the server refuses a voice
 * without a length so a half-written row can never exist.
 *
 * Safari/iPad records `audio/mp4`, Chrome `audio/webm;codecs=opus`; the first
 * supported type wins, and the server sniffs the bytes anyway (never the name).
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
  /** Why the last attempt failed, in words a person can read. */
  error: string | null;
  start: () => Promise<void>;
  stop: () => Promise<void>;
  discard: () => void;
};

const MAX_SECONDS = 300;
const CANDIDATE_TYPES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'];

function pickMimeType(): string | undefined {
  if (typeof MediaRecorder === 'undefined') return undefined;
  return CANDIDATE_TYPES.find((type) => {
    try {
      return MediaRecorder.isTypeSupported(type);
    } catch {
      return false;
    }
  });
}

export function useVoiceNote(): VoiceNote {
  const [state, setState] = useState<VoiceNoteState>('idle');
  const [seconds, setSeconds] = useState(0);
  const [media, setMedia] = useState<MediaRow | null>(null);
  const [duration, setDuration] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const chunks = useRef<Blob[]>([]);
  const startedAt = useRef<number>(0);
  const ticker = useRef<ReturnType<typeof setInterval> | null>(null);
  const hardStop = useRef<ReturnType<typeof setTimeout> | null>(null);

  const release = useCallback(() => {
    if (ticker.current !== null) clearInterval(ticker.current);
    ticker.current = null;
    if (hardStop.current !== null) clearTimeout(hardStop.current);
    hardStop.current = null;
    for (const track of stream.current?.getTracks() ?? []) track.stop();
    stream.current = null;
    recorder.current = null;
  }, []);

  useEffect(() => release, [release]);

  const discard = useCallback(() => {
    release();
    chunks.current = [];
    setState('idle');
    setSeconds(0);
    setMedia(null);
    setDuration(null);
  }, [release]);

  const finish = useCallback(async (discarded: boolean) => {
    const active = recorder.current;
    if (!active || active.state === 'inactive') return;
    const spoken = Math.max(1, Math.round((Date.now() - startedAt.current) / 1000));

    const stopped = new Promise<void>((resolve) => {
      active.addEventListener('stop', () => resolve(), { once: true });
    });
    active.stop();
    await stopped;
    release();

    if (discarded) {
      chunks.current = [];
      setState('idle');
      setSeconds(0);
      return;
    }

    setState('saving');
    const type = active.mimeType || chunks.current[0]?.type || 'audio/webm';
    const blob = new Blob(chunks.current, { type });
    chunks.current = [];
    if (blob.size === 0) {
      setState('idle');
      setError('Nothing was recorded.');
      return;
    }
    try {
      const file = new File([blob], `story-${Date.now()}.${type.includes('mp4') ? 'm4a' : 'webm'}`, { type });
      const uploaded = await api.uploadMedia(file);
      setMedia(uploaded);
      setDuration(Math.min(spoken, MAX_SECONDS));
      setState('ready');
    } catch (failure) {
      setState('idle');
      setError(failure instanceof Error ? failure.message : 'The recording did not go.');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [release]);

  const start = useCallback(async () => {
    setError(null);
    setMedia(null);
    setDuration(null);
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setError('This device cannot record sound.');
      return;
    }
    try {
      const captured = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.current = captured;
      const mimeType = pickMimeType();
      const next = new MediaRecorder(captured, mimeType ? { mimeType } : undefined);
      chunks.current = [];
      next.addEventListener('dataavailable', (event: BlobEvent) => {
        if (event.data.size > 0) chunks.current.push(event.data);
      });
      recorder.current = next;
      startedAt.current = Date.now();
      next.start();
      setState('recording');
      setSeconds(0);
      ticker.current = setInterval(() => {
        const elapsed = Math.floor((Date.now() - startedAt.current) / 1000);
        setSeconds(elapsed);
        if (elapsed >= MAX_SECONDS) void finish(false);
      }, 250);
      // The same ceiling, belt and braces: a throttled tab can miss a tick.
      hardStop.current = setTimeout(() => void finish(false), MAX_SECONDS * 1000);
    } catch {
      release();
      setState('idle');
      setError('The microphone was not allowed.');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [release]);

  const stop = useCallback(() => finish(false), [finish]);

  return { state, seconds, media, duration, error, start, stop, discard };
}