/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  Flame,
  Gauge,
  Megaphone,
  Monitor,
  Pause,
  Play,
  RotateCcw,
  Settings,
  Smartphone,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { RoadTailorEngine } from './game/engine';
import {
  DEFAULT_SETTINGS,
  TRAFFIC_DENSITY_CONFIG,
  loadSettings,
  type DeviceMode,
  type GraphicsQuality,
  type HudSnapshot,
  type TrafficDensity,
} from './game/types';

type ControlKey = 'left' | 'right' | 'throttle' | 'brake' | 'nitro' | 'horn';

const INITIAL_HUD: HudSnapshot = {
  phase: 'menu',
  speedKmh: 95,
  gear: 3,
  score: 0,
  bestScore: 0,
  combo: 0,
  comboTimerRatio: 0,
  nitro: 65,
  isBoosting: false,
  nearMiss: null,
  distanceM: 0,
  bestDistanceM: 0,
  cameraMode: 'chase',
  controlMode: 'buttons',
  brakeActive: false,
  collisionSpeedKmh: 0,
  isScraping: false,
  tiltSupported: false,
  tiltActive: false,
  webglError: false,
  settings: loadSettings() ?? DEFAULT_SETTINGS,
};

const DENSITY_OPTIONS: Array<{ id: TrafficDensity; label: string }> = [
  { id: 'low', label: TRAFFIC_DENSITY_CONFIG.low.label },
  { id: 'medium', label: TRAFFIC_DENSITY_CONFIG.medium.label },
  { id: 'high', label: TRAFFIC_DENSITY_CONFIG.high.label },
  { id: 'extreme', label: TRAFFIC_DENSITY_CONFIG.extreme.label },
];

const QUALITY_OPTIONS: Array<{ id: GraphicsQuality; label: string }> = [
  { id: 'low', label: 'منخفضة' },
  { id: 'medium', label: 'متوسطة' },
  { id: 'high', label: 'عالية' },
];

const DEVICE_OPTIONS: Array<{ id: DeviceMode; label: string }> = [
  { id: 'auto', label: 'تلقائي' },
  { id: 'mobile', label: 'هاتف' },
  { id: 'desktop', label: 'حاسوب' },
];

function formatDistance(m: number): string {
  if (m >= 1000) return `${(m / 1000).toFixed(2)} كم`;
  return `${m} م`;
}

function detectAutoMobile(): boolean {
  if (typeof window === 'undefined') return false;
  const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const touchPoints = navigator.maxTouchPoints > 0;
  const narrow = window.innerWidth <= 900;
  const mobileUA = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
  return coarse || touchPoints || narrow || mobileUA;
}

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<RoadTailorEngine | null>(null);
  const pausedForSettingsRef = useRef(false);

  // Multi-touch pointer tracking so multiple fingers can steer + gas + nitro + horn simultaneously
  const activePointersRef = useRef<Map<number, ControlKey>>(new Map());
  const keyStateRef = useRef<Record<ControlKey, boolean>>({
    left: false,
    right: false,
    throttle: false,
    brake: false,
    nitro: false,
    horn: false,
  });

  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [autoIsMobile, setAutoIsMobile] = useState<boolean>(() => detectAutoMobile());
  const [isLandscape, setIsLandscape] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth > window.innerHeight : true,
  );
  const [pressed, setPressed] = useState<Record<ControlKey, boolean>>({
    left: false,
    right: false,
    throttle: false,
    brake: false,
    nitro: false,
    horn: false,
  });

  const isMobileUI =
    hud.settings.deviceMode === 'mobile'
      ? true
      : hud.settings.deviceMode === 'desktop'
        ? false
        : autoIsMobile;

  useEffect(() => {
    const updateViewport = () => {
      setAutoIsMobile(detectAutoMobile());
      setIsLandscape(window.innerWidth > window.innerHeight);
    };
    window.addEventListener('resize', updateViewport);
    window.addEventListener('orientationchange', updateViewport);
    return () => {
      window.removeEventListener('resize', updateViewport);
      window.removeEventListener('orientationchange', updateViewport);
    };
  }, []);

  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;
    const engine = new RoadTailorEngine(el, setHud);
    engineRef.current = engine;

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  // Recomputes effective input combining active keyboard keys and all held touch pointers
  const syncControls = () => {
    const next: Record<ControlKey, boolean> = { ...keyStateRef.current };
    for (const k of activePointersRef.current.values()) {
      next[k] = true;
    }
    engineRef.current?.setInput(next);
    setPressed(next);
  };

  const clearAllInputs = () => {
    activePointersRef.current.clear();
    keyStateRef.current = {
      left: false,
      right: false,
      throttle: false,
      brake: false,
      nitro: false,
      horn: false,
    };
    syncControls();
  };

  const openSettings = () => {
    engineRef.current?.unlockAudio();
    clearAllInputs();
    if (hud.phase === 'playing') {
      engineRef.current?.togglePause();
      pausedForSettingsRef.current = true;
    } else {
      pausedForSettingsRef.current = false;
    }
    setSettingsOpen(true);
  };

  const closeSettings = () => {
    setSettingsOpen(false);
    if (pausedForSettingsRef.current) {
      pausedForSettingsRef.current = false;
      engineRef.current?.togglePause();
    }
  };

  // Keyboard controls (Arrows/WASD, Space brake, Shift nitro, H horn, C camera, M mute, P/Esc pause)
  useEffect(() => {
    const setKey = (code: string, down: boolean) => {
      if (down) engineRef.current?.unlockAudio();

      if (code === 'ArrowLeft' || code === 'KeyA') keyStateRef.current.left = down;
      else if (code === 'ArrowRight' || code === 'KeyD') keyStateRef.current.right = down;
      else if (code === 'ArrowUp' || code === 'KeyW') keyStateRef.current.throttle = down;
      else if (code === 'ArrowDown' || code === 'KeyS' || code === 'Space')
        keyStateRef.current.brake = down;
      else if (code === 'ShiftLeft' || code === 'ShiftRight' || code === 'KeyN')
        keyStateRef.current.nitro = down;
      else if (code === 'KeyH') keyStateRef.current.horn = down;
      else return;

      syncControls();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (
        ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(e.code)
      ) {
        e.preventDefault();
      }
      if (e.repeat) return;

      if (e.code === 'Escape' && settingsOpen) {
        closeSettings();
        return;
      }
      if (e.code === 'KeyP' || e.code === 'Escape') {
        if (!settingsOpen) engineRef.current?.togglePause();
        return;
      }
      if (e.code === 'KeyC') {
        engineRef.current?.toggleCamera();
        return;
      }
      if (e.code === 'KeyM') {
        engineRef.current?.toggleMute();
        return;
      }
      if (e.code === 'Enter' && !settingsOpen) {
        setHud((current) => {
          if (current.phase === 'menu') engineRef.current?.start();
          else if (current.phase === 'crashed') engineRef.current?.restart();
          else if (current.phase === 'paused') engineRef.current?.togglePause();
          return current;
        });
        return;
      }
      setKey(e.code, true);
    };

    const onKeyUp = (e: KeyboardEvent) => {
      setKey(e.code, false);
    };

    const onBlur = () => {
      clearAllInputs();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  });

  // Multi-touch pointer handlers using pointerId + capture
  const onPadDown =
    (key: ControlKey): React.PointerEventHandler<HTMLButtonElement> =>
    (e) => {
      e.preventDefault();
      engineRef.current?.unlockAudio();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore if unsupported
      }
      activePointersRef.current.set(e.pointerId, key);
      syncControls();
    };

  const onPadUp: React.PointerEventHandler<HTMLButtonElement> = (e) => {
    e.preventDefault();
    if (activePointersRef.current.delete(e.pointerId)) {
      syncControls();
    }
  };

  const handleToggleControlMode = () => {
    const next = hud.controlMode === 'buttons' ? 'tilt' : 'buttons';
    void engineRef.current?.setControlMode(next);
  };

  const compactLandscape = isMobileUI && isLandscape;

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#0b1220] text-white">
      {/* Isolated WebGL canvas mount container */}
      <div ref={mountRef} className="absolute inset-0 h-full w-full" />

      {/* Fallback if WebGL fails */}
      {hud.webglError && (
        <div className="absolute inset-0 z-50 flex flex-col items-center justify-center bg-slate-950 p-6 text-center">
          <h1 className="mb-3 text-3xl font-extrabold text-white">خيّاط الطريق</h1>
          <p className="max-w-md text-slate-300">
            تعذّر تشغيل الرسوميات ثلاثية الأبعاد (WebGL) على هذا المتصفح. جرّب تحديث المتصفح أو
            تفعيل تسريع العتاد.
          </p>
        </div>
      )}

      {/* Subtle screen-edge scrape / nitro frame */}
      {hud.phase === 'playing' && hud.isScraping && (
        <div className="pointer-events-none absolute inset-0 z-10 border-4 border-amber-400/80" />
      )}
      {hud.phase === 'playing' && hud.isBoosting && (
        <div className="pointer-events-none absolute inset-0 z-10 border-4 border-sky-400/55" />
      )}

      {/* Near-miss sequential Arabic message (upper sky area — zero road occlusion, 1.5s duration) */}
      {hud.phase === 'playing' && hud.nearMiss && (
        <div
          key={hud.nearMiss.id}
          className="pointer-events-none absolute inset-x-0 top-[14%] z-20 flex flex-col items-center px-4 text-center sm:top-[13%]"
        >
          <div className="text-3xl font-extrabold tracking-tight text-amber-300 drop-shadow-[0_4px_12px_rgba(0,0,0,0.85)] sm:text-5xl">
            {hud.nearMiss.message}
          </div>
          <div className="mt-1 flex items-center gap-2 text-sm font-bold text-white drop-shadow-[0_2px_6px_rgba(0,0,0,0.9)] sm:text-base tabular-nums">
            <span>{hud.nearMiss.tierLabel}</span>
            <span aria-hidden="true" className="text-amber-400">
              ·
            </span>
            <span className="font-speed text-emerald-300">+{hud.nearMiss.basePoints}</span>
            {hud.nearMiss.combo > 1 && (
              <>
                <span aria-hidden="true" className="text-amber-400">
                  ×
                </span>
                <span className="font-speed text-amber-300">{hud.nearMiss.combo}</span>
                <span aria-hidden="true" className="text-slate-300">
                  =
                </span>
                <span className="font-speed text-emerald-200">+{hud.nearMiss.totalPoints}</span>
              </>
            )}
          </div>
        </div>
      )}

      {/* Minimal Top HUD */}
      {(hud.phase === 'playing' || hud.phase === 'paused') && (
        <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex items-start justify-between gap-2 p-3 sm:p-5">
          {/* Speed, Gear, Distance & Nitro gauge */}
          <div className="rounded-xl border border-white/15 bg-[#0b1220]/84 px-3.5 py-2 shadow-lg sm:px-4 sm:py-2.5">
            <div className="flex items-baseline gap-2">
              <span className="font-speed text-2xl font-bold leading-none text-white sm:text-4xl">
                {hud.speedKmh}
              </span>
              <span className="text-[11px] font-bold text-amber-400 sm:text-xs">كم/س</span>
              <span aria-hidden="true" className="text-slate-600">
                |
              </span>
              <span className="font-speed text-xs font-bold text-sky-300 sm:text-sm">
                G{hud.gear}
              </span>
            </div>

            {/* Nitro thin bar */}
            <div className="mt-1.5 flex items-center gap-2">
              <Flame
                className={`h-3.5 w-3.5 shrink-0 ${
                  hud.isBoosting ? 'text-sky-300' : 'text-amber-400'
                }`}
              />
              <div className="h-1.5 w-24 overflow-hidden rounded-full bg-slate-700/90 sm:w-28">
                <div
                  className={`h-full transition-[width] duration-75 ${
                    hud.isBoosting ? 'bg-sky-400' : 'bg-amber-400'
                  }`}
                  style={{ width: `${hud.nitro}%` }}
                />
              </div>
            </div>

            <div className="mt-1 flex items-center gap-2 text-[11px] text-slate-300 tabular-nums sm:text-xs">
              <span>{formatDistance(hud.distanceM)}</span>
              <span aria-hidden="true" className="text-slate-500">
                ·
              </span>
              <span className="font-speed text-amber-300">{hud.score}</span>
              {hud.combo > 1 && (
                <span className="font-speed font-bold text-emerald-300">×{hud.combo}</span>
              )}
            </div>

            {/* Combo decay bar */}
            {hud.combo > 0 && (
              <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full bg-emerald-400"
                  style={{ width: `${Math.round(hud.comboTimerRatio * 100)}%` }}
                />
              </div>
            )}
          </div>

          {/* Action buttons: Horn (desktop quick click), Camera, Tilt, Mute, Settings, Pause */}
          <div className="pointer-events-auto flex items-center gap-1.5 sm:gap-2">
            {!isMobileUI && (
              <button
                type="button"
                onPointerDown={onPadDown('horn')}
                onPointerUp={onPadUp}
                onPointerCancel={onPadUp}
                onPointerLeave={onPadUp}
                className={`flex h-10 items-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition whitespace-nowrap shrink-0 sm:h-11 sm:text-sm ${
                  pressed.horn
                    ? 'border-amber-300 bg-amber-400 text-slate-950'
                    : 'border-white/15 bg-[#0b1220]/84 text-white hover:bg-[#172236]'
                }`}
                aria-label="كلاكسون"
                title="كلاكسون (H)"
              >
                <Megaphone className="h-4 w-4 text-amber-400" />
                <span className="hidden lg:inline">كلاكسون</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => engineRef.current?.toggleCamera()}
              className="flex h-10 items-center gap-1.5 rounded-xl border border-white/15 bg-[#0b1220]/84 px-2.5 text-xs font-bold text-white transition hover:bg-[#172236] active:scale-95 whitespace-nowrap shrink-0 sm:h-11 sm:px-3 sm:text-sm"
              aria-label="تبديل الكاميرا"
              title="تبديل الكاميرا (C)"
            >
              <Camera className="h-4 w-4 text-amber-400" />
              <span className="hidden md:inline">
                {hud.cameraMode === 'chase' ? 'خلفية' : 'داخلية'}
              </span>
            </button>

            {hud.tiltSupported && isMobileUI && (
              <button
                type="button"
                onClick={handleToggleControlMode}
                className={`flex h-10 items-center gap-1 rounded-xl border px-2.5 text-xs font-bold transition active:scale-95 whitespace-nowrap shrink-0 sm:h-11 sm:px-3 sm:text-sm ${
                  hud.controlMode === 'tilt'
                    ? 'border-amber-400 bg-amber-500 text-slate-950'
                    : 'border-white/15 bg-[#0b1220]/84 text-white hover:bg-[#172236]'
                }`}
                aria-label="التحكم بالإمالة"
                title="التحكم بإمالة الهاتف"
              >
                <Smartphone className="h-4 w-4" />
                <span className="hidden sm:inline">إمالة</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => engineRef.current?.toggleMute()}
              className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/15 bg-[#0b1220]/84 text-white transition hover:bg-[#172236] active:scale-95 shrink-0 sm:h-11 sm:w-11"
              aria-label={hud.settings.muted ? 'تشغيل الصوت' : 'كتم الصوت'}
              title={hud.settings.muted ? 'تشغيل الصوت (M)' : 'كتم الصوت (M)'}
            >
              {hud.settings.muted ? (
                <VolumeX className="h-5 w-5 text-red-400" />
              ) : (
                <Volume2 className="h-5 w-5 text-emerald-400" />
              )}
            </button>

            <button
              type="button"
              onClick={openSettings}
              className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/15 bg-[#0b1220]/84 text-white transition hover:bg-[#172236] active:scale-95 shrink-0 sm:h-11 sm:w-11"
              aria-label="الإعدادات"
              title="الإعدادات"
            >
              <Settings className="h-5 w-5 text-slate-200" />
            </button>

            <button
              type="button"
              onClick={() => engineRef.current?.togglePause()}
              className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/15 bg-[#0b1220]/84 text-white transition hover:bg-[#172236] active:scale-95 shrink-0 sm:h-11 sm:w-11"
              aria-label={hud.phase === 'paused' ? 'متابعة' : 'إيقاف مؤقت'}
              title="إيقاف مؤقت (P)"
            >
              {hud.phase === 'paused' ? (
                <Play className="h-5 w-5 fill-current text-amber-400" />
              ) : (
                <Pause className="h-5 w-5 text-white" />
              )}
            </button>
          </div>
        </div>
      )}

      {/* Multi-touch Controls for Mobile / Auto-Mobile (adapts to Portrait & Landscape) */}
      {hud.phase === 'playing' && !settingsOpen && isMobileUI && (
        <div
          dir="ltr"
          className={`pointer-events-none absolute inset-x-0 bottom-0 z-20 flex items-end justify-between ${
            compactLandscape ? 'p-3 pb-3' : 'p-3.5 pb-5'
          }`}
        >
          {/* Left cluster: Steering + Horn above */}
          <div className="pointer-events-auto flex flex-col items-start gap-2.5">
            <button
              type="button"
              onPointerDown={onPadDown('horn')}
              onPointerUp={onPadUp}
              onPointerCancel={onPadUp}
              onContextMenu={(e) => e.preventDefault()}
              aria-label="كلاكسون"
              className={`flex items-center gap-1.5 rounded-xl border-2 px-3.5 font-bold transition ${
                compactLandscape ? 'h-10 text-xs' : 'h-11 text-xs'
              } ${
                pressed.horn
                  ? 'border-amber-300 bg-amber-400 text-slate-950 scale-95'
                  : 'border-amber-400/50 bg-[#0b1220]/76 text-amber-200'
              }`}
            >
              <Megaphone className="h-4 w-4" />
              <span>كلاكسون</span>
            </button>

            <div className="flex items-center gap-2.5">
              {hud.controlMode === 'buttons' ? (
                <>
                  <button
                    type="button"
                    onPointerDown={onPadDown('left')}
                    onPointerUp={onPadUp}
                    onPointerCancel={onPadUp}
                    onContextMenu={(e) => e.preventDefault()}
                    aria-label="يسار"
                    className={`flex items-center justify-center rounded-2xl border-2 transition ${
                      compactLandscape ? 'h-14 w-16' : 'h-16 w-16'
                    } ${
                      pressed.left
                        ? 'border-amber-400 bg-amber-500 text-slate-950 scale-95'
                        : 'border-white/25 bg-[#0b1220]/74 text-white'
                    }`}
                  >
                    <ChevronLeft className="h-9 w-9 stroke-[2.5]" />
                  </button>
                  <button
                    type="button"
                    onPointerDown={onPadDown('right')}
                    onPointerUp={onPadUp}
                    onPointerCancel={onPadUp}
                    onContextMenu={(e) => e.preventDefault()}
                    aria-label="يمين"
                    className={`flex items-center justify-center rounded-2xl border-2 transition ${
                      compactLandscape ? 'h-14 w-16' : 'h-16 w-16'
                    } ${
                      pressed.right
                        ? 'border-amber-400 bg-amber-500 text-slate-950 scale-95'
                        : 'border-white/25 bg-[#0b1220]/74 text-white'
                    }`}
                  >
                    <ChevronRight className="h-9 w-9 stroke-[2.5]" />
                  </button>
                </>
              ) : (
                <div className="rounded-xl border border-amber-400/50 bg-[#0b1220]/82 px-3 py-2.5 text-xs font-bold text-amber-300">
                  أمل الهاتف للتوجيه
                </div>
              )}
            </div>
          </div>

          {/* Right cluster: Nitro above + Brake & Gas */}
          <div className="pointer-events-auto flex flex-col items-end gap-2.5">
            <button
              type="button"
              onPointerDown={onPadDown('nitro')}
              onPointerUp={onPadUp}
              onPointerCancel={onPadUp}
              onContextMenu={(e) => e.preventDefault()}
              aria-label="نيترو"
              className={`flex items-center gap-1.5 rounded-xl border-2 px-4 font-bold transition ${
                compactLandscape ? 'h-10 text-xs' : 'h-11 text-xs'
              } ${
                pressed.nitro && hud.nitro > 2
                  ? 'border-sky-300 bg-sky-500 text-slate-950 scale-95'
                  : hud.nitro > 10
                    ? 'border-sky-400/60 bg-[#0b1220]/78 text-sky-200'
                    : 'border-white/15 bg-[#0b1220]/50 text-slate-500'
              }`}
            >
              <Flame className="h-4 w-4" />
              <span>نيترو</span>
              <span className="font-speed">{hud.nitro}%</span>
            </button>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onPointerDown={onPadDown('brake')}
                onPointerUp={onPadUp}
                onPointerCancel={onPadUp}
                onContextMenu={(e) => e.preventDefault()}
                className={`flex flex-col items-center justify-center rounded-2xl border-2 font-bold transition ${
                  compactLandscape ? 'h-14 w-16 text-xs' : 'h-16 w-18 text-sm'
                } ${
                  pressed.brake
                    ? 'border-red-400 bg-red-600 text-white scale-95'
                    : 'border-red-400/45 bg-[#0b1220]/74 text-red-200'
                }`}
              >
                <span>فرامل</span>
              </button>
              <button
                type="button"
                onPointerDown={onPadDown('throttle')}
                onPointerUp={onPadUp}
                onPointerCancel={onPadUp}
                onContextMenu={(e) => e.preventDefault()}
                className={`flex flex-col items-center justify-center rounded-2xl border-2 font-bold transition ${
                  compactLandscape ? 'h-14 w-20 text-xs' : 'h-16 w-22 text-sm'
                } ${
                  pressed.throttle
                    ? 'border-emerald-300 bg-emerald-500 text-slate-950 scale-95'
                    : 'border-emerald-400/45 bg-[#0b1220]/74 text-emerald-200'
                }`}
              >
                <Gauge className="mb-0.5 h-4 w-4" />
                <span>بنزين</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Discreet Desktop Key Hint Strip (only when in Desktop UI mode) */}
      {hud.phase === 'playing' && !settingsOpen && !isMobileUI && (
        <div className="pointer-events-none absolute inset-x-0 bottom-3 z-20 flex justify-center px-4">
          <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 rounded-xl bg-[#0b1220]/68 px-4 py-1.5 text-[11px] font-medium text-slate-200">
            <span>الأسهم / WASD: قيادة</span>
            <span aria-hidden="true" className="text-slate-500">·</span>
            <span>Shift: نيترو</span>
            <span aria-hidden="true" className="text-slate-500">·</span>
            <span>H: كلاكسون</span>
            <span aria-hidden="true" className="text-slate-500">·</span>
            <span>Space: فرامل</span>
            <span aria-hidden="true" className="text-slate-500">·</span>
            <span>C: كاميرا</span>
          </div>
        </div>
      )}

      {/* Start Overlay */}
      {hud.phase === 'menu' && !settingsOpen && (
        <div className="pointer-events-none absolute inset-0 z-30 flex flex-col items-center justify-between bg-gradient-to-b from-[#0b1220]/62 via-transparent to-[#0b1220]/84 px-5 py-10 sm:py-14">
          <div className="text-center">
            <h1 className="text-5xl font-extrabold tracking-tight text-white drop-shadow-md sm:text-6xl">
              خيّاط الطريق
            </h1>
            <p className="mt-2.5 text-sm font-medium text-slate-100 drop-shadow sm:text-base">
              الطريق السيار الجزائري · خيّط بين السيارات واجمع النقاط والكومبو
            </p>
          </div>

          <div className="pointer-events-auto flex flex-col items-center gap-3.5">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => engineRef.current?.start()}
                className="flex min-w-[200px] items-center justify-center gap-2.5 rounded-2xl bg-amber-500 px-8 py-4 text-xl font-extrabold text-slate-950 shadow-xl transition hover:bg-amber-400 active:scale-95 whitespace-nowrap shrink-0"
              >
                <Play className="h-6 w-6 fill-current" />
                <span>ابدأ السياقة</span>
              </button>

              <button
                type="button"
                onClick={openSettings}
                className="flex h-[60px] items-center justify-center gap-2 rounded-2xl border border-white/20 bg-[#0b1220]/85 px-5 text-base font-bold text-white shadow-xl transition hover:bg-[#172236] active:scale-95 whitespace-nowrap shrink-0"
                aria-label="الإعدادات"
              >
                <Settings className="h-5 w-5 text-amber-400" />
                <span>الإعدادات</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs font-medium text-slate-200">
              <span>الأسهم أو لمس الشاشة للتوجيه</span>
              <span aria-hidden="true" className="text-slate-400">
                ·
              </span>
              <span>Shift نيترو</span>
              <span aria-hidden="true" className="text-slate-400">
                ·
              </span>
              <span>H كلاكسون</span>
              <span aria-hidden="true" className="text-slate-400">
                ·
              </span>
              <span>C كاميرا</span>
            </div>
          </div>
        </div>
      )}

      {/* Settings Modal (Device Mode, Traffic Density, Graphics Quality, Volume & Mute) */}
      {settingsOpen && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-[#0b1220]/76 p-4">
          <div className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-2xl border border-white/15 bg-[#0f172a] p-5 shadow-2xl sm:p-6">
            <div className="flex items-center justify-between border-b border-white/10 pb-3.5">
              <h2 className="text-2xl font-extrabold text-white">الإعدادات</h2>
              <button
                type="button"
                onClick={closeSettings}
                className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/15 bg-slate-800 text-slate-200 transition hover:bg-slate-700"
                aria-label="إغلاق"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 space-y-4">
              {/* Device Mode (Auto / Mobile / Desktop) */}
              <div>
                <div className="mb-2 flex items-center justify-between text-sm">
                  <span className="font-bold text-white">وضع الجهاز والتحكم</span>
                  <span className="text-xs text-slate-400">
                    {isMobileUI ? 'واجهة هاتف' : 'واجهة حاسوب'}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {DEVICE_OPTIONS.map((opt) => {
                    const active = hud.settings.deviceMode === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() =>
                          engineRef.current?.updateSettings({ deviceMode: opt.id })
                        }
                        className={`flex items-center justify-center gap-1.5 rounded-xl border px-2 py-2.5 text-sm font-bold transition whitespace-nowrap ${
                          active
                            ? 'border-amber-400 bg-amber-500 text-slate-950'
                            : 'border-white/10 bg-slate-800/80 text-slate-200 hover:bg-slate-700'
                        }`}
                      >
                        {opt.id === 'mobile' && <Smartphone className="h-4 w-4" />}
                        {opt.id === 'desktop' && <Monitor className="h-4 w-4" />}
                        <span>{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Traffic Density */}
              <div>
                <div className="mb-2 flex items-center justify-between text-sm">
                  <span className="font-bold text-white">كثافة السيارات</span>
                  <span className="text-xs text-slate-400">ممر آمن متاح دائمًا</span>
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {DENSITY_OPTIONS.map((opt) => {
                    const active = hud.settings.trafficDensity === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() =>
                          engineRef.current?.updateSettings({ trafficDensity: opt.id })
                        }
                        className={`rounded-xl border px-2 py-2.5 text-xs font-bold transition whitespace-nowrap ${
                          active
                            ? 'border-amber-400 bg-amber-500 text-slate-950'
                            : 'border-white/10 bg-slate-800/80 text-slate-200 hover:bg-slate-700'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Graphics Quality */}
              <div>
                <div className="mb-2 text-sm font-bold text-white">جودة الرسوم</div>
                <div className="grid grid-cols-3 gap-2">
                  {QUALITY_OPTIONS.map((opt) => {
                    const active = hud.settings.graphicsQuality === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() =>
                          engineRef.current?.updateSettings({ graphicsQuality: opt.id })
                        }
                        className={`rounded-xl border px-3 py-2.5 text-sm font-bold transition whitespace-nowrap ${
                          active
                            ? 'border-amber-400 bg-amber-500 text-slate-950'
                            : 'border-white/10 bg-slate-800/80 text-slate-200 hover:bg-slate-700'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Audio Volume & Mute */}
              <div>
                <div className="mb-2 flex items-center justify-between text-sm">
                  <span className="font-bold text-white">مستوى الصوت</span>
                  <span className="font-speed text-xs text-amber-400 tabular-nums">
                    {hud.settings.muted ? 'مكتوم' : `${Math.round(hud.settings.volume * 100)}%`}
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => engineRef.current?.toggleMute()}
                    className={`flex h-11 items-center gap-2 rounded-xl border px-3.5 text-xs font-bold transition whitespace-nowrap shrink-0 ${
                      hud.settings.muted
                        ? 'border-red-400/50 bg-red-600/20 text-red-200'
                        : 'border-emerald-400/40 bg-emerald-600/20 text-emerald-200'
                    }`}
                  >
                    {hud.settings.muted ? (
                      <>
                        <VolumeX className="h-4 w-4" />
                        <span>مكتوم</span>
                      </>
                    ) : (
                      <>
                        <Volume2 className="h-4 w-4" />
                        <span>مفعّل</span>
                      </>
                    )}
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={Math.round(hud.settings.volume * 100)}
                    onChange={(e) => {
                      const val = Number(e.target.value) / 100;
                      engineRef.current?.unlockAudio();
                      engineRef.current?.updateSettings({
                        volume: val,
                        muted: val === 0,
                      });
                    }}
                    className="h-2.5 flex-1 cursor-pointer appearance-none rounded-lg bg-slate-700 accent-amber-500"
                    aria-label="مستوى الصوت"
                  />
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={closeSettings}
              className="mt-5 w-full rounded-xl bg-amber-500 py-3.5 text-base font-extrabold text-slate-950 transition hover:bg-amber-400 active:scale-95"
            >
              حفظ ومتابعة
            </button>
          </div>
        </div>
      )}

      {/* Pause Overlay */}
      {hud.phase === 'paused' && !settingsOpen && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#0b1220]/68 p-5">
          <div className="flex w-full max-w-sm flex-col items-center rounded-2xl border border-white/15 bg-[#0f172a] p-7 text-center shadow-2xl">
            <h2 className="text-3xl font-extrabold text-white">إيقاف مؤقت</h2>
            <p className="mt-2 text-sm text-slate-300 tabular-nums">
              النقاط <span className="font-speed font-bold text-amber-300">{hud.score}</span> ·{' '}
              {formatDistance(hud.distanceM)}
            </p>
            <div className="mt-6 flex w-full flex-col gap-3">
              <button
                type="button"
                onClick={() => engineRef.current?.togglePause()}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-amber-500 py-3.5 text-lg font-extrabold text-slate-950 transition hover:bg-amber-400 active:scale-95"
              >
                <Play className="h-5 w-5 fill-current" />
                <span>متابعة</span>
              </button>
              <button
                type="button"
                onClick={openSettings}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-slate-800 py-3 text-base font-bold text-white transition hover:bg-slate-700 active:scale-95"
              >
                <Settings className="h-4 w-4 text-amber-400" />
                <span>الإعدادات</span>
              </button>
              <button
                type="button"
                onClick={() => engineRef.current?.restart()}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-slate-800 py-3 text-base font-bold text-white transition hover:bg-slate-700 active:scale-95"
              >
                <RotateCcw className="h-4 w-4" />
                <span>إعادة المحاولة</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Crash Overlay */}
      {hud.phase === 'crashed' && !settingsOpen && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#0b1220]/70 p-5">
          <div className="flex w-full max-w-sm flex-col items-center rounded-2xl border border-red-400/35 bg-[#0f172a] p-7 text-center shadow-2xl">
            <h2 className="text-3xl font-extrabold text-red-400">وقع اصطدام!</h2>
            <p className="mt-1.5 text-sm text-slate-300">
              سرعة الاصطدام{' '}
              <span className="font-speed font-bold text-white">{hud.collisionSpeedKmh}</span>{' '}
              كم/س
            </p>

            <div className="mt-5 grid w-full grid-cols-2 gap-3 border-y border-white/10 py-4 tabular-nums">
              <div>
                <div className="text-xs text-slate-400">النقاط</div>
                <div className="font-speed mt-0.5 text-2xl font-extrabold text-emerald-300">
                  {hud.score}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-400">أفضل نقاط</div>
                <div className="font-speed mt-0.5 text-2xl font-extrabold text-amber-400">
                  {hud.bestScore}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-400">المسافة</div>
                <div className="mt-0.5 text-lg font-extrabold text-white">
                  {formatDistance(hud.distanceM)}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-400">أفضل مسافة</div>
                <div className="mt-0.5 text-lg font-extrabold text-slate-200">
                  {formatDistance(hud.bestDistanceM)}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => engineRef.current?.restart()}
              className="mt-6 flex w-full items-center justify-center gap-2 rounded-xl bg-amber-500 py-3.5 text-lg font-extrabold text-slate-950 transition hover:bg-amber-400 active:scale-95"
            >
              <RotateCcw className="h-5 w-5" />
              <span>جرّب مرة أخرى</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
