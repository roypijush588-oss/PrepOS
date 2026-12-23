export type DemoAlarmSoundId =
  | 'classic_chime'
  | 'radar_pulse'
  | 'sunrise_marimba'
  | 'crystal_bell'
  | 'digital_beep'
  | 'galaxy_harp';

export type AlarmSoundId = DemoAlarmSoundId | 'device_default' | 'device_custom';

export interface AlarmSoundOption {
  id: AlarmSoundId;
  name: string;
  tagline: string;
  badge: string;
  wavUrl: string;
}

export const DEFAULT_ALARM_SOUND_ID: AlarmSoundId = 'classic_chime';

export const DEMO_ALARM_SOUNDS: AlarmSoundOption[] = [
  {
    id: 'classic_chime',
    name: 'Classic Chime',
    tagline: 'Bright rising major chime',
    badge: 'Default',
    wavUrl: '/sounds/alarm_classic_chime.wav',
  },
  {
    id: 'radar_pulse',
    name: 'Radar Pulse',
    tagline: 'Crisp smartphone beacon pulse',
    badge: 'Popular',
    wavUrl: '/sounds/alarm_radar_pulse.wav',
  },
  {
    id: 'sunrise_marimba',
    name: 'Morning Marimba',
    tagline: 'Warm melodic marimba tune',
    badge: 'Popular',
    wavUrl: '/sounds/alarm_sunrise_marimba.wav',
  },
  {
    id: 'crystal_bell',
    name: 'Zen Temple Bell',
    tagline: 'Calm resonant focus bell',
    badge: 'Calm',
    wavUrl: '/sounds/alarm_crystal_bell.wav',
  },
  {
    id: 'digital_beep',
    name: 'Digital Watch',
    tagline: 'Classic retro double-beep alarm',
    badge: 'Crisp',
    wavUrl: '/sounds/alarm_digital_beep.wav',
  },
  {
    id: 'galaxy_harp',
    name: 'Cosmic Harp',
    tagline: 'Airy pentatonic shimmer chime',
    badge: 'Gentle',
    wavUrl: '/sounds/alarm_galaxy_harp.wav',
  },
];

const VALID_SOUND_IDS = new Set<string>([
  ...DEMO_ALARM_SOUNDS.map((s) => s.id),
  'device_default',
  'device_custom',
]);

export const sanitizeAlarmSoundId = (value: unknown): AlarmSoundId => {
  if (typeof value === 'string' && VALID_SOUND_IDS.has(value)) {
    return value as AlarmSoundId;
  }
  return DEFAULT_ALARM_SOUND_ID;
};

export const getDemoSoundOption = (soundId: string): AlarmSoundOption => {
  return (
    DEMO_ALARM_SOUNDS.find((s) => s.id === soundId) || DEMO_ALARM_SOUNDS[0]
  );
};

export const getAlarmSoundDisplayName = (
  soundId?: string,
  customLabel?: string
): string => {
  if (soundId === 'device_default') return 'Phone Default Alarm';
  if (soundId === 'device_custom') {
    return customLabel?.trim() ? customLabel.trim() : 'Custom Phone Ringtone';
  }
  return getDemoSoundOption(soundId || DEFAULT_ALARM_SOUND_ID).name;
};

let activeAudioEl: HTMLAudioElement | null = null;
let previewStopTimer: number | null = null;
let sharedFallbackCtx: AudioContext | null = null;

const getOrCreateAudioCtx = (externalRef?: { current: AudioContext | null }): AudioContext | null => {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (externalRef) {
      if (!externalRef.current || externalRef.current.state === 'closed') {
        externalRef.current = new AudioCtx();
      }
      if (externalRef.current.state === 'suspended') {
        externalRef.current.resume().catch(() => {});
      }
      return externalRef.current;
    }
    if (!sharedFallbackCtx || sharedFallbackCtx.state === 'closed') {
      sharedFallbackCtx = new AudioCtx();
    }
    if (sharedFallbackCtx.state === 'suspended') {
      sharedFallbackCtx.resume().catch(() => {});
    }
    return sharedFallbackCtx;
  } catch {
    return null;
  }
};

export const playSynthAlarmPhrase = (
  soundId: string,
  externalRef?: { current: AudioContext | null }
): void => {
  const ctx = getOrCreateAudioCtx(externalRef);
  if (!ctx) return;

  const now = ctx.currentTime;
  const playTone = (
    offset: number,
    freq: number,
    dur: number,
    type: OscillatorType = 'sine',
    peak = 0.22
  ) => {
    const startAt = now + offset;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, startAt);
    gain.gain.setValueAtTime(0.0001, startAt);
    gain.gain.exponentialRampToValueAtTime(peak, startAt + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, startAt + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(startAt);
    osc.stop(startAt + dur + 0.02);
  };

  switch (soundId) {
    case 'radar_pulse':
      [
        [0, 880, 0.18],
        [0.18, 880, 0.18],
        [0.36, 880, 0.18],
        [0.56, 1318.5, 0.42],
      ].forEach(([off, f, d]) => playTone(off, f, d, 'triangle', 0.24));
      break;
    case 'sunrise_marimba':
      [
        [0, 392.0, 0.24],
        [0.18, 493.88, 0.24],
        [0.36, 587.33, 0.28],
        [0.56, 783.99, 0.45],
      ].forEach(([off, f, d]) => playTone(off, f, d, 'sine', 0.26));
      break;
    case 'crystal_bell':
      playTone(0, 587.33, 1.4, 'sine', 0.26);
      playTone(0, 1174.66, 0.9, 'sine', 0.1);
      playTone(0.7, 880, 1.0, 'sine', 0.18);
      break;
    case 'digital_beep':
      [0, 0.12, 0.3, 0.42, 0.84, 0.96, 1.14, 1.26].forEach((off) =>
        playTone(off, 2048, 0.075, 'square', 0.14)
      );
      break;
    case 'galaxy_harp':
      [523.25, 587.33, 659.25, 783.99, 1046.5].forEach((f, idx) =>
        playTone(idx * 0.13, f, 0.65, 'sine', 0.2)
      );
      break;
    case 'classic_chime':
    default:
      [523.25, 659.25, 783.99, 1046.5].forEach((f, idx) => {
        playTone(idx * 0.11, f, 0.48, 'sine', 0.24);
        playTone(0.7 + idx * 0.11, f, 0.48, 'sine', 0.18);
      });
      break;
  }
};

export const stopWebAlarmPreview = (): void => {
  if (previewStopTimer !== null) {
    window.clearTimeout(previewStopTimer);
    previewStopTimer = null;
  }
  if (activeAudioEl) {
    try {
      activeAudioEl.pause();
      activeAudioEl.currentTime = 0;
    } catch {
      // Ignore cleanup errors
    }
    activeAudioEl.onended = null;
    activeAudioEl.onerror = null;
    activeAudioEl = null;
  }
};

export const previewWebAlarmSound = (
  soundId: string,
  onEnded?: () => void
): void => {
  stopWebAlarmPreview();
  const option = getDemoSoundOption(soundId);

  const finish = () => {
    stopWebAlarmPreview();
    onEnded?.();
  };

  try {
    const audio = new Audio(option.wavUrl);
    activeAudioEl = audio;
    audio.onended = finish;
    audio.onerror = () => {
      playSynthAlarmPhrase(option.id);
      previewStopTimer = window.setTimeout(finish, 2200);
    };
    previewStopTimer = window.setTimeout(finish, 3600);
    void audio.play().catch(() => {
      playSynthAlarmPhrase(option.id);
    });
  } catch {
    playSynthAlarmPhrase(option.id);
    previewStopTimer = window.setTimeout(finish, 2200);
  }
};

export const playWebAlarmCycle = (
  soundId: string,
  audioCtxRef: { current: AudioContext | null }
): void => {
  const option = getDemoSoundOption(soundId);
  try {
    const audio = new Audio(option.wavUrl);
    audio.onerror = () => {
      playSynthAlarmPhrase(option.id, audioCtxRef);
    };
    void audio.play().catch(() => {
      playSynthAlarmPhrase(option.id, audioCtxRef);
    });
  } catch {
    playSynthAlarmPhrase(option.id, audioCtxRef);
  }
};
