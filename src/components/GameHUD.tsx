import React, { useRef } from 'react';
import { Flashlight, Map as MapIcon, Pause, Volume2, VolumeX } from 'lucide-react';
import { HudSnapshot } from '../game/types';

interface GameHUDProps {
  hud: HudSnapshot;
  onPause: () => void;
  onOpenMap: () => void;
  onToggleMute: () => void;
  onInteract: () => void;
  onJump: () => void;
  onToggleCrouch: () => void;
  onToggleFlashlight: () => void;
  onTouchMove: (x: number, y: number, sprint: boolean) => void;
  onTouchLook: (dx: number, dy: number) => void;
  onSelectElevatorFloor: (floor: 1 | 2 | 3) => void;
  onToggleElevatorDoors: () => void;
}

function formatTime(totalSeconds: number): string {
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const GameHUD: React.FC<GameHUDProps> = ({
  hud,
  onPause,
  onOpenMap,
  onToggleMute,
  onInteract,
  onJump,
  onToggleCrouch,
  onToggleFlashlight,
  onTouchMove,
  onTouchLook,
  onSelectElevatorFloor,
  onToggleElevatorDoors,
}) => {
  const stickRef = useRef<HTMLDivElement | null>(null);
  const stickPointerId = useRef<number | null>(null);
  const lookPointerId = useRef<number | null>(null);
  const lastLookPos = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  const handleStickDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    stickPointerId.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    updateStick(e.clientX, e.clientY);
  };

  const handleStickMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (stickPointerId.current !== e.pointerId) return;
    e.stopPropagation();
    updateStick(e.clientX, e.clientY);
  };

  const handleStickUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (stickPointerId.current !== e.pointerId) return;
    stickPointerId.current = null;
    onTouchMove(0, 0, false);
  };

  const updateStick = (clientX: number, clientY: number) => {
    const el = stickRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const maxR = rect.width * 0.45;
    const dx = clientX - cx;
    const dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    const clamped = Math.min(dist, maxR);
    const nx = dist > 2 ? (dx / dist) * (clamped / maxR) : 0;
    const ny = dist > 2 ? (-dy / dist) * (clamped / maxR) : 0;
    onTouchMove(nx, ny, dist > maxR * 0.85);
  };

  const handleLookDown = (e: React.PointerEvent<HTMLDivElement>) => {
    lookPointerId.current = e.pointerId;
    lastLookPos.current = { x: e.clientX, y: e.clientY };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleLookMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (lookPointerId.current !== e.pointerId) return;
    const dx = e.clientX - lastLookPos.current.x;
    const dy = e.clientY - lastLookPos.current.y;
    lastLookPos.current = { x: e.clientX, y: e.clientY };
    onTouchLook(dx, dy);
  };

  const handleLookUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (lookPointerId.current === e.pointerId) {
      lookPointerId.current = null;
    }
  };

  const tensionOpacity = Math.min(
    0.65,
    hud.snakeProximity * 0.45 + (hud.snakeAlertState === 'chase' ? 0.22 : 0)
  );
  const allKeycardsFound = hud.keycardsCollected >= hud.totalKeycards;
  const isCinematicGrab = hud.capturePhase !== 'inactive';

  return (
    <div className="pointer-events-none fixed inset-0 z-10 overflow-hidden">
      {/* Danger Proximity Vignette */}
      {!isCinematicGrab && tensionOpacity > 0.04 && (
        <div
          className="pointer-events-none absolute inset-0 transition-opacity duration-200"
          style={{
            opacity: tensionOpacity,
            background:
              'radial-gradient(circle at center, transparent 48%, rgba(153, 27, 27, 0.72) 100%)',
          }}
        />
      )}

      {/* Subtle Peripheral Locker Enclosure Shadow (leaves center open to see through 3D locker vents) */}
      {!isCinematicGrab && hud.isHiding && (
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse at center, transparent 36%, rgba(5, 7, 10, 0.86) 82%)',
          }}
        />
      )}

      {/* 5-Phase Standalone Cinematic Horror Capture: Letterbox Bars, Vignette, Bite Flash & Gullet Darkness */}
      {isCinematicGrab && (() => {
        const sp = hud.swallowProgress;
        const barBlend = Math.min(1, sp / 0.14);
        const bitePulse = hud.captureBiteFlash;
        const darkness = hud.captureDarkness;
        const barPx = `${(barBlend * 8.5).toFixed(2)}vh`;
        return (
          <>
            <div
              className="pointer-events-none absolute inset-0"
              style={{
                opacity: Math.min(0.92, 0.28 + sp * 0.68 + bitePulse * 0.35),
                background:
                  'radial-gradient(circle at center, transparent 26%, rgba(92, 4, 10, 0.92) 100%)',
              }}
            />
            {bitePulse > 0.02 && (
              <div
                className="pointer-events-none absolute inset-0 bg-[#5e0408]"
                style={{ opacity: Math.min(0.65, bitePulse * 0.65) }}
              />
            )}
            {darkness > 0.01 && (
              <div
                className="pointer-events-none absolute inset-0 bg-[#040001]"
                style={{ opacity: darkness }}
              />
            )}
            <div
              className="pointer-events-none absolute inset-x-0 top-0 bg-black"
              style={{ height: barPx }}
            />
            <div
              className="pointer-events-none absolute inset-x-0 bottom-0 bg-black"
              style={{ height: barPx }}
            />
          </>
        );
      })()}

      {/* Top Perimeter Cluster */}
      {!isCinematicGrab && (
      <div className="flex items-start justify-between p-4 sm:p-5">
        {/* Floor, Zone, Timer & Alert */}
        <div className="rounded-md border border-white/10 bg-[#090c10]/82 px-3.5 py-2 text-xs text-zinc-200">
          <div className="flex items-center gap-2 font-medium">
            <span className="text-amber-400">Floor {hud.floor}</span>
            <span aria-hidden="true" className="text-zinc-500">·</span>
            <span>{hud.zoneName}</span>
            <span aria-hidden="true" className="text-zinc-500">·</span>
            <span className="font-mono-num text-zinc-400">{formatTime(hud.elapsedSeconds)}</span>
          </div>
          {allKeycardsFound && hud.snakeAlertState !== 'chase' && (
            <div className="mt-1 text-[11px] font-medium text-emerald-400">
              All keycards secured — escape via 1F South Main Exit
            </div>
          )}
          {hud.snakeObserved && hud.progressionTier < 3 && (
            <div className="mt-1 text-[11px] font-semibold text-sky-300">
              Eye contact holding it back — keep watching or back away
            </div>
          )}
          {!hud.snakeObserved && hud.snakeAlertState === 'investigate' && hud.snakeProximity > 0.25 && (
            <div className="mt-1 text-[11px] font-medium text-amber-300">
              It heard your trail — searching nearby
            </div>
          )}
          {hud.progressionTier >= 3 && hud.snakeAlertState === 'chase' && (
            <div className="mt-1 text-[11px] font-semibold text-red-400">
              Final hunt — the giant serpent is hunting relentlessly!
            </div>
          )}
          {hud.progressionTier < 3 && !hud.snakeObserved && hud.snakeAlertState === 'chase' && (
            <div className="mt-1 text-[11px] font-semibold text-red-400">
              Serpent pursuing — run or hide in a locker
            </div>
          )}
        </div>

        {/* Keycards & Map/Audio/Pause Actions */}
        <div className="pointer-events-auto flex items-center gap-2">
          <div className="flex h-10 items-center gap-2.5 rounded-md border border-white/10 bg-[#090c10]/85 px-3 text-xs font-medium text-zinc-100">
            <svg viewBox="0 0 20 14" className="h-3.5 w-5 text-sky-400" fill="none" aria-hidden="true">
              <rect x="1" y="1" width="18" height="12" rx="2" stroke="currentColor" strokeWidth="1.6" />
              <line x1="1" y1="5" x2="19" y2="5" stroke="currentColor" strokeWidth="1.6" />
            </svg>
            <span className="font-mono-num">
              {hud.keycardsCollected}/{hud.totalKeycards}
            </span>
            <span aria-hidden="true" className="hidden text-zinc-600 sm:inline">|</span>
            <span className="hidden items-center gap-1.5 text-[11px] sm:flex">
              {([1, 2, 3] as const).map((fl) => {
                const got = hud.collectedKeycardFloors.includes(fl);
                return (
                  <span
                    key={fl}
                    className={got ? 'font-semibold text-sky-400' : 'text-zinc-500'}
                  >
                    {fl}F
                  </span>
                );
              })}
            </span>
          </div>

          <button
            type="button"
            onClick={onOpenMap}
            aria-label="Open School Blueprint Map"
            title="School Map (M)"
            className="flex h-10 items-center gap-1.5 rounded-md border border-white/10 bg-[#090c10]/85 px-3 text-xs font-medium text-zinc-200 transition-colors hover:border-white/25 hover:text-white"
          >
            <MapIcon className="h-4 w-4" />
            <span className="hidden sm:inline">Map</span>
          </button>

          <button
            type="button"
            onClick={onToggleMute}
            aria-label={hud.muted ? 'Unmute Audio' : 'Mute Audio'}
            className="flex h-10 w-10 items-center justify-center rounded-md border border-white/10 bg-[#090c10]/85 text-zinc-200 transition-colors hover:border-white/25 hover:text-white"
          >
            {hud.muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={onPause}
            aria-label="Pause Game"
            className="flex h-10 w-10 items-center justify-center rounded-md border border-white/10 bg-[#090c10]/85 text-zinc-200 transition-colors hover:border-white/25 hover:text-white"
          >
            <Pause className="h-4 w-4" />
          </button>
        </div>
      </div>
      )}

      {/* Key 3 Final Escape Countdown */}
      {!isCinematicGrab && hud.escapeCountdownSeconds !== null && hud.escapeCountdownMax !== null && (
        <div className="pointer-events-none mx-auto mt-1 flex max-w-xs justify-center px-4 sm:absolute sm:top-4 sm:left-1/2 sm:mt-0 sm:-translate-x-1/2">
          <div
            className={`w-full min-w-[210px] rounded-md border px-3.5 py-2 text-center shadow-2xl ${
              hud.escapeCountdownSeconds <= 15
                ? 'animate-pulse border-red-500/80 bg-[#1c0609]/92 text-red-100'
                : 'border-red-500/45 bg-[#12070a]/88 text-red-100'
            }`}
          >
            <div className="flex items-center justify-between gap-3">
              <span className="text-[10px] font-bold tracking-widest text-red-300 uppercase">
                Exit Countdown
              </span>
              <span
                className={`font-mono-num text-base font-bold ${
                  hud.escapeCountdownSeconds <= 15 ? 'text-red-400' : 'text-amber-300'
                }`}
              >
                {formatTime(hud.escapeCountdownSeconds)}
              </span>
            </div>
            <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-black/50">
              <div
                className={`h-full transition-[width] duration-150 ${
                  hud.escapeCountdownSeconds <= 15 ? 'bg-red-500' : 'bg-amber-400'
                }`}
                style={{
                  width: `${Math.max(
                    0,
                    Math.min(100, (hud.escapeCountdownSeconds / Math.max(1, hud.escapeCountdownMax)) * 100)
                  )}%`,
                }}
              />
            </div>
            <div className="mt-1 text-[10px] font-medium text-red-200/85">
              Unlock 1F South Main Exit
            </div>
          </div>
        </div>
      )}

      {/* Status Notification Banner */}
      {!isCinematicGrab && hud.statusBanner && (
        <div
          className={`mx-auto max-w-md px-4 text-center ${
            hud.escapeCountdownSeconds !== null ? 'mt-2 sm:mt-16' : 'mt-1'
          }`}
        >
          <div className="inline-block rounded-md border border-amber-500/30 bg-[#0b0f14]/88 px-4 py-2 text-xs font-medium text-amber-200">
            {hud.statusBanner}
          </div>
        </div>
      )}

      {/* Center Crosshair & Interaction Prompt */}
      {hud.swallowProgress === 0 && hud.hidingPhase !== 'entering' && hud.hidingPhase !== 'exiting' && (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <div className="h-1.5 w-1.5 rounded-full bg-white/75 shadow-[0_0_4px_rgba(0,0,0,0.9)]" />
          {hud.promptText && (
            <div className="mt-5 rounded-md border border-white/15 bg-[#090c10]/88 px-3.5 py-1.5 text-xs font-medium text-zinc-100">
              {hud.touchMode
                ? hud.interactKind === 'hide'
                  ? 'Tap Hide to Enter Locker'
                  : hud.interactKind === 'exit_locker'
                  ? 'Tap Exit to Leave Locker'
                  : hud.promptText.replace('Press E · ', 'Tap Interact · ')
                : hud.promptText}
            </div>
          )}
        </div>
      )}

      {/* Touch Look Surface (Right Half of Screen when Touch Mode enabled) */}
      {!isCinematicGrab && hud.touchMode && (
        <div
          onPointerDown={handleLookDown}
          onPointerMove={handleLookMove}
          onPointerUp={handleLookUp}
          onPointerCancel={handleLookUp}
          className="pointer-events-auto absolute inset-y-16 right-0 left-1/3 z-0"
        />
      )}

      {/* Bottom Perimeter Status: Posture & Flashlight (unlimited sprint) */}
      {!isCinematicGrab && (
      <div className="pointer-events-none absolute bottom-4 left-4 flex flex-col gap-1.5">
        <div className="rounded-md border border-white/10 bg-[#090c10]/82 px-3 py-2 text-xs text-zinc-300">
          <div className="flex items-center gap-2 text-[11px] text-zinc-300">
            <span>
              {hud.isHiding
                ? 'Hidden'
                : hud.isCrouching
                ? 'Crouching'
                : hud.isSprinting
                ? 'Sprinting'
                : 'Standing'}
            </span>
            <span aria-hidden="true" className="text-zinc-500">·</span>
            <span>Light {hud.flashlightOn ? 'On' : 'Off'}</span>
          </div>
        </div>
      </div>
      )}

      {/* Elevator Cabin Floor Panel (Desktop 1/2/3 keys or Click/Touch Buttons) */}
      {hud.elevator.insideCabin && !hud.isHiding && hud.swallowProgress === 0 && (
        <div
          className={`pointer-events-auto absolute right-4 bottom-40 z-20 w-44 rounded-lg border bg-[#090d14]/92 p-3 text-zinc-100 shadow-2xl sm:bottom-6 ${
            hud.elevator.stalled ? 'border-red-500/60' : 'border-sky-400/35'
          }`}
        >
          <div className="flex items-center justify-between border-b border-white/10 pb-2 text-[11px]">
            <span className="font-semibold tracking-wider text-zinc-400 uppercase">Elevator</span>
            <span
              className={`font-mono-num font-bold ${
                hud.elevator.stalled ? 'text-red-400' : 'text-sky-300'
              }`}
            >
              {hud.elevator.stalled
                ? `! ${hud.elevator.displayFloor}F`
                : hud.elevator.phase === 'moving'
                ? `${hud.elevator.targetFloor > hud.elevator.displayFloor ? '▲' : '▼'} ${hud.elevator.displayFloor}F`
                : `• ${hud.elevator.displayFloor}F`}
            </span>
          </div>
          <div className="mt-2.5 grid grid-cols-3 gap-1.5">
            {([1, 2, 3] as const).map((fl) => {
              const isTarget =
                (hud.elevator.phase === 'moving' || hud.elevator.phase === 'closing') &&
                hud.elevator.targetFloor === fl;
              const isHere = hud.elevator.phase === 'idle' && hud.elevator.displayFloor === fl;
              return (
                <button
                  key={fl}
                  type="button"
                  onClick={() => onSelectElevatorFloor(fl)}
                  className={`flex min-h-[42px] items-center justify-center rounded border text-xs font-bold transition-colors active:scale-95 ${
                    isTarget
                      ? 'border-amber-400 bg-amber-500/25 text-amber-200'
                      : isHere
                      ? 'border-sky-400/70 bg-sky-500/25 text-sky-200'
                      : 'border-white/15 bg-[#121824] text-zinc-200 hover:border-white/30'
                  }`}
                >
                  {fl}F
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={onToggleElevatorDoors}
            disabled={hud.elevator.phase === 'moving'}
            className={`mt-2 flex min-h-[36px] w-full items-center justify-center rounded border bg-[#121824] text-[11px] font-medium transition-colors hover:border-white/30 hover:text-white disabled:opacity-75 ${
              hud.elevator.stalled
                ? 'border-red-500/40 text-red-300'
                : 'border-white/15 text-zinc-300'
            }`}
          >
            {hud.elevator.stalled
              ? 'Lift Stalled — Hold On'
              : hud.elevator.phase === 'moving'
              ? `En route to ${hud.elevator.targetFloor}F`
              : hud.elevator.doorsOpen
              ? 'Close Doors (E)'
              : 'Open Doors (E)'}
          </button>
        </div>
      )}

      {/* Subtle Desktop Mouse Aim Cue when Pointer Not Locked */}
      {!hud.touchMode && !hud.pointerLocked && !hud.isHiding && hud.swallowProgress === 0 && (
        <div className="pointer-events-none absolute inset-x-0 bottom-4 hidden justify-center sm:flex">
          <div className="rounded-md border border-white/10 bg-[#090c10]/78 px-3 py-1.5 text-[11px] text-zinc-400">
            Click viewport to lock mouse aim · M Map · F Light · Esc Pause
          </div>
        </div>
      )}

      {/* Android / Mobile Touch Controls */}
      {!isCinematicGrab && hud.touchMode && (
        <>
          {/* Left Virtual Thumbstick */}
          <div
            ref={stickRef}
            onPointerDown={handleStickDown}
            onPointerMove={handleStickMove}
            onPointerUp={handleStickUp}
            onPointerCancel={handleStickUp}
            className="pointer-events-auto absolute bottom-24 left-5 z-20 flex h-28 w-28 items-center justify-center rounded-full border border-white/20 bg-[#0b0e14]/65"
          >
            <div className="h-10 w-10 rounded-full border border-white/30 bg-zinc-200/25" />
          </div>

          {/* Right Ergonomic Action Buttons (>= 48px) */}
          <div className="pointer-events-auto absolute right-4 bottom-6 z-20 grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={onInteract}
              className="flex h-12 min-w-[68px] items-center justify-center rounded-md border border-amber-500/40 bg-amber-600/85 px-3 text-xs font-semibold text-zinc-950 active:scale-95"
            >
              {hud.interactKind === 'hide'
                ? 'Hide'
                : hud.interactKind === 'exit_locker'
                ? 'Exit'
                : hud.interactKind === 'keycard'
                ? 'Grab'
                : hud.interactKind === 'elevator_call'
                ? 'Call Lift'
                : hud.interactKind === 'elevator_panel'
                ? 'Doors'
                : hud.interactKind === 'door'
                ? 'Open'
                : 'Interact'}
            </button>
            <button
              type="button"
              onClick={onJump}
              className="flex h-12 min-w-[68px] items-center justify-center rounded-md border border-white/20 bg-[#0d1117]/85 px-3 text-xs font-medium text-zinc-100 active:scale-95"
            >
              Jump
            </button>
            <button
              type="button"
              onClick={onToggleCrouch}
              className={`flex h-12 min-w-[68px] items-center justify-center rounded-md border px-3 text-xs font-medium active:scale-95 ${
                hud.isCrouching
                  ? 'border-amber-400 bg-amber-500/25 text-amber-200'
                  : 'border-white/20 bg-[#0d1117]/85 text-zinc-100'
              }`}
            >
              Crouch
            </button>
            <button
              type="button"
              onClick={onToggleFlashlight}
              aria-label="Toggle Flashlight"
              className={`flex h-12 min-w-[68px] items-center justify-center rounded-md border px-3 text-xs font-medium active:scale-95 ${
                hud.flashlightOn
                  ? 'border-sky-400/50 bg-sky-500/20 text-sky-200'
                  : 'border-white/20 bg-[#0d1117]/85 text-zinc-300'
              }`}
            >
              <Flashlight className="h-4 w-4" />
            </button>
          </div>
        </>
      )}
    </div>
  );
};
