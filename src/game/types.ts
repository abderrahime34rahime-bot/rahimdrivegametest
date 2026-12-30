export type GamePhase = 'menu' | 'playing' | 'paused' | 'crashed';
export type CameraMode = 'chase' | 'cockpit';
export type ControlMode = 'buttons' | 'tilt';
export type TrafficDensity = 'low' | 'medium' | 'high' | 'extreme';
export type GraphicsQuality = 'low' | 'medium' | 'high';
export type DeviceMode = 'auto' | 'mobile' | 'desktop';

export interface GameSettings {
  trafficDensity: TrafficDensity;
  graphicsQuality: GraphicsQuality;
  deviceMode: DeviceMode;
  volume: number; // 0..1
  muted: boolean;
}

export const SETTINGS_STORAGE_KEY = 'khayat_settings_v1';

export const DEFAULT_SETTINGS: GameSettings = {
  trafficDensity: 'medium',
  graphicsQuality: 'high',
  deviceMode: 'auto',
  volume: 0.75,
  muted: false,
};

export const TRAFFIC_DENSITY_CONFIG: Record<
  TrafficDensity,
  {
    label: string;
    targetActive: number;
    maxPool: number;
    minGapZ: number;
    maxNearbyLanes: number; // Always < 4 to keep a passable lane!
  }
> = {
  low:     { label: 'قليلة',        targetActive: 6,  maxPool: 20, minGapZ: 38, maxNearbyLanes: 2 },
  medium:  { label: 'متوسطة',       targetActive: 10, maxPool: 20, minGapZ: 28, maxNearbyLanes: 2 },
  high:    { label: 'كثيرة',        targetActive: 14, maxPool: 20, minGapZ: 22, maxNearbyLanes: 3 },
  extreme: { label: 'مزدحمة جدًا',  targetActive: 18, maxPool: 20, minGapZ: 18, maxNearbyLanes: 3 },
};

export const NEAR_MISS_MESSAGES = [
  'اهاه !',
  'قريب خبطتها الحاج !!',
  'لالا اديها معاك و خلاص ؟!',
] as const;

export type NearMissTier = 'close' | 'very_close' | 'razor';

export interface NearMissEvent {
  id: number;
  message: string;
  tierLabel: string;
  basePoints: number;
  combo: number;
  totalPoints: number;
}

export function loadSettings(): GameSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<GameSettings>;
    const trafficDensity: TrafficDensity =
      parsed.trafficDensity && ['low', 'medium', 'high', 'extreme'].includes(parsed.trafficDensity)
        ? parsed.trafficDensity
        : DEFAULT_SETTINGS.trafficDensity;
    const graphicsQuality: GraphicsQuality =
      parsed.graphicsQuality && ['low', 'medium', 'high'].includes(parsed.graphicsQuality)
        ? parsed.graphicsQuality
        : DEFAULT_SETTINGS.graphicsQuality;
    const deviceMode: DeviceMode =
      parsed.deviceMode && ['auto', 'mobile', 'desktop'].includes(parsed.deviceMode)
        ? parsed.deviceMode
        : DEFAULT_SETTINGS.deviceMode;
    const volume =
      typeof parsed.volume === 'number' && Number.isFinite(parsed.volume)
        ? Math.min(1, Math.max(0, parsed.volume))
        : DEFAULT_SETTINGS.volume;
    const muted = typeof parsed.muted === 'boolean' ? parsed.muted : DEFAULT_SETTINGS.muted;
    return { trafficDensity, graphicsQuality, deviceMode, volume, muted };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: GameSettings): void {
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage failures
  }
}

export interface InputState {
  left: boolean;
  right: boolean;
  throttle: boolean;
  brake: boolean;
  nitro: boolean;
  horn: boolean;
  /** Normalized tilt steering value in [-1, 1] when ControlMode === 'tilt' */
  tiltAxis: number;
}

export interface HudSnapshot {
  phase: GamePhase;
  speedKmh: number;
  gear: number;
  score: number;
  bestScore: number;
  combo: number;
  comboTimerRatio: number; // 0..1
  nitro: number; // 0..100
  isBoosting: boolean;
  nearMiss: NearMissEvent | null;
  distanceM: number;
  bestDistanceM: number;
  cameraMode: CameraMode;
  controlMode: ControlMode;
  brakeActive: boolean;
  collisionSpeedKmh: number;
  isScraping: boolean;
  tiltSupported: boolean;
  tiltActive: boolean;
  webglError: boolean;
  settings: GameSettings;
}

/** Algerian autoroute geometry constants (in meters, +X right, +Y up, -Z forward) */
export const ROAD = {
  LANE_COUNT: 4,
  LANE_WIDTH: 3.7,
  SHOULDER_WIDTH: 2.3,
  SEGMENT_LENGTH: 80,
  SEGMENT_COUNT: 7,
  get CARRIAGEWAY_WIDTH() {
    return this.LANE_COUNT * this.LANE_WIDTH; // 14.8m
  },
  get HALF_CARRIAGEWAY() {
    return this.CARRIAGEWAY_WIDTH / 2; // 7.4m
  },
  get TOTAL_WIDTH() {
    return this.CARRIAGEWAY_WIDTH + this.SHOULDER_WIDTH * 2; // 19.4m
  },
  get HALF_DRIVABLE() {
    return this.HALF_CARRIAGEWAY + this.SHOULDER_WIDTH - 0.55; // 9.15m
  },
  laneCenterX(laneIndex: number): number {
    // laneIndex 0 = leftmost (fast), 3 = rightmost (slow)
    return -this.HALF_CARRIAGEWAY + (laneIndex + 0.5) * this.LANE_WIDTH;
  },
} as const;

export const SPEED = {
  CRUISE_KMH: 95,
  MIN_KMH: 40,
  MAX_KMH: 230,
  NITRO_MAX_KMH: 285,
  ACCEL_KMH_S: 52,
  NITRO_ACCEL_KMH_S: 105,
  BRAKE_KMH_S: 98,
  COAST_DECEL_KMH_S: 16,
  kmhToMs(kmh: number): number {
    return kmh / 3.6;
  },
} as const;
