/**
 * THE VOICE RECORDER'S STATE MACHINE — one copy, shared by every microphone.
 *
 * The Owlery grew this first (a letter's voice caps at 60 s) and it is the part
 * worth keeping: a recording has a GENERATION, and a completion may only act if
 * its generation is still the active one. Without that, a stop from an abandoned
 * take can upload over — or clear — a take that replaced it, and a discard can
 * race the upload that was already in flight.
 *
 * `useVoiceNote` drives these; the unit tests in `test/owlery.test.ts` exercise
 * them directly, with no DOM. Nothing here touches React or the network.
 */

export type RecorderLifecycle = {
  generation: number;
  phase: 'recording' | 'stopping';
  discarded: boolean;
};

/** Ask a recording to stop. `shouldStop` is false when it was not recording. */
export function requestRecorderStop(
  lifecycle: RecorderLifecycle,
  discard: boolean,
): { lifecycle: RecorderLifecycle; shouldStop: boolean } {
  return {
    lifecycle: {
      ...lifecycle,
      phase: 'stopping',
      discarded: lifecycle.discarded || discard,
    },
    shouldStop: lifecycle.phase === 'recording',
  };
}

/** A new take may begin only when no lifecycle is live. */
export function recorderCanStart(lifecycle: RecorderLifecycle | null): boolean {
  return lifecycle === null;
}

/** The microphone may be asked for only when nothing else is asking, uploading or recording. */
export function recorderCanRequest(
  requesting: boolean,
  uploading: boolean,
  lifecycle: RecorderLifecycle | null,
): boolean {
  return !requesting && !uploading && recorderCanStart(lifecycle);
}

/** A completion owns the UI only while its own generation is still the active one. */
export function recorderCompletionOwns(
  activeGeneration: number | null,
  completingGeneration: number,
): boolean {
  return activeGeneration === completingGeneration;
}

/** One take, in flight. */
export type RecordingSession = {
  lifecycle: RecorderLifecycle;
  recorder: MediaRecorder;
  stream: MediaStream;
  chunks: Blob[];
  interval: ReturnType<typeof setInterval> | null;
  hardStop: ReturnType<typeof setTimeout> | null;
  startedAt: number;
  finalized: boolean;
};

export function clearSessionTimers(session: RecordingSession): void {
  if (session.interval !== null) {
    clearInterval(session.interval);
    session.interval = null;
  }
  if (session.hardStop !== null) {
    clearTimeout(session.hardStop);
    session.hardStop = null;
  }
}

export function releaseSessionTracks(session: RecordingSession): void {
  session.stream.getTracks().forEach((track) => track.stop());
}

/** Whole seconds recorded, at least 1, never past the take's own ceiling. */
export function elapsedRecordingSeconds(session: RecordingSession, maxSeconds: number): number {
  return Math.min(maxSeconds, Math.max(1, Math.round((Date.now() - session.startedAt) / 1000)));
}

/**
 * Safari/iPad records `audio/mp4`, Chrome `audio/webm;codecs=opus`. The first
 * supported type wins; the server sniffs the bytes anyway and never trusts a
 * filename.
 */
const CANDIDATE_TYPES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'];

export function voiceMimeType(): string | undefined {
  if (typeof MediaRecorder === 'undefined') return undefined;
  return CANDIDATE_TYPES.find((type) => {
    try {
      return MediaRecorder.isTypeSupported(type);
    } catch {
      return false;
    }
  });
}

/** The extension for what the browser actually produced. */
export function voiceExtension(mime: string): string {
  if (mime.includes('mp4')) return 'm4a';
  if (mime.includes('ogg')) return 'ogg';
  if (mime.includes('mpeg')) return 'mp3';
  if (mime.includes('wav')) return 'wav';
  return 'webm';
}

/** Can this device record at all? Asked once, at first paint. */
export function voiceCanRecord(): boolean {
  return (
    typeof MediaRecorder !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    typeof navigator.mediaDevices?.getUserMedia === 'function'
  );
}
