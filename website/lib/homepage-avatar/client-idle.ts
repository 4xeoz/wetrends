const DEFAULT_IDLE_TIMEOUT_MS = 60_000;
const VISITOR_SPEECH_WATCHDOG_MS = 10_000;
const SAMPLE_INTERVAL_MS = 100;
const SAMPLE_SIZE = 1_024;
const AUDIBLE_RMS = 0.005;
const MAX_TIMER_DELAY_MS = 2_147_483_647;

const configuredTimeout = Number(process.env.NEXT_PUBLIC_HOMEPAGE_AVATAR_IDLE_TIMEOUT_MS);
const idleTimeoutMs = Number.isSafeInteger(configuredTimeout) && configuredTimeout > 0 &&
  configuredTimeout <= MAX_TIMER_DELAY_MS ? configuredTimeout : DEFAULT_IDLE_TIMEOUT_MS;

function createAudioContext() {
  try {
    return typeof AudioContext === 'undefined' ? undefined : new AudioContext();
  } catch {
    return undefined;
  }
}

function observeAudio(context: AudioContext | undefined, stream: MediaStream, samples: Float32Array<ArrayBuffer>) {
  if (!context || !stream.getAudioTracks?.().length) return;

  const input = context.createMediaStreamSource(stream);
  const analyser = context.createAnalyser();
  analyser.fftSize = samples.length;
  // Inspect the signal without creating another path to the speakers.
  input.connect(analyser);
  return {
    audible() {
      if (context.state !== 'running') return false;
      analyser.getFloatTimeDomainData(samples);
      let squared = 0;
      for (const sample of samples) squared += sample * sample;
      samples.fill(0);
      return squared >= samples.length * AUDIBLE_RMS ** 2;
    },
    close: () => input.disconnect(),
  };
}

export function createAvatarIdleMonitor(onIdle: () => void) {
  const context = createAudioContext();
  const samples = new Float32Array(SAMPLE_SIZE);
  let guide: ReturnType<typeof observeAudio>;
  let visitor: ReturnType<typeof observeAudio>;
  let lastActivityAt: number | undefined;
  let visitorSpeechUntil = 0;
  let timer: number | undefined;

  function resume() {
    if (context?.state === 'suspended') {
      void context.resume().catch(() => {
        // The analyser cannot resume if this attempt was closed.
      });
    }
  }

  function check() {
    window.clearTimeout(timer);
    if (lastActivityAt === undefined) return;

    const now = Date.now();
    // Confirm sustained visitor speech locally if Anam's speech-ended event is late or missing.
    const checkVisitor = visitorSpeechUntil > 0 && now >= visitorSpeechUntil;
    if (guide?.audible() || (checkVisitor && visitor?.audible())) lastActivityAt = now;
    const remaining = Math.max(lastActivityAt, visitorSpeechUntil) + idleTimeoutMs - now;
    if (remaining <= 0) {
      onIdle();
      return;
    }

    const maxDelay = guide || (visitorSpeechUntil > 0 && visitor) ? SAMPLE_INTERVAL_MS : MAX_TIMER_DELAY_MS;
    timer = window.setTimeout(check, Math.min(remaining, maxDelay));
  }

  // Start is a visitor gesture. Unlock the analyser before permission or provider requests.
  resume();

  return {
    ready() {
      lastActivityAt = Date.now();
      check();
    },
    visitorSpeech(speaking: boolean) {
      const now = Date.now();
      visitorSpeechUntil = speaking ? now + VISITOR_SPEECH_WATCHDOG_MS : 0;
      if (lastActivityAt !== undefined) lastActivityAt = now;
      check();
    },
    visitorMessage() {
      if (lastActivityAt === undefined) return;
      lastActivityAt = Date.now();
      check();
    },
    useVisitorAudio(stream: MediaStream) {
      visitor = observeAudio(context, stream, samples);
    },
    useGuideAudio(stream: MediaStream) {
      guide?.close();
      guide = observeAudio(context, stream, samples);
      check();
    },
    resume,
    close() {
      window.clearTimeout(timer);
      lastActivityAt = undefined;
      guide?.close();
      guide = undefined;
      visitor?.close();
      visitor = undefined;
      if (context && context.state !== 'closed') {
        void context.close().catch(() => {
          // Stream inputs have already been disconnected.
        });
      }
    },
  };
}
