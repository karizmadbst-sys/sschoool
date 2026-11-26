/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { GameHUD } from './components/GameHUD';
import { LoadingScreen } from './components/LoadingScreen';
import { PauseModal } from './components/PauseModal';
import { SchoolMapModal } from './components/SchoolMapModal';
import { TitleScreen } from './components/TitleScreen';
import { GameEngine, readSavedQuality } from './game/engine/GameEngine';
import { GraphicsQuality, HudSnapshot } from './game/types';

function detectTouchDevice(): boolean {
  if (typeof window === 'undefined') return false;
  return 'ontouchstart' in window || navigator.maxTouchPoints > 0;
}

const DEFAULT_QUALITY: GraphicsQuality = detectTouchDevice() ? 'low' : 'medium';

function getInitialQuality(): GraphicsQuality {
  if (typeof window !== 'undefined') {
    const qParam = new URLSearchParams(window.location.search).get('quality');
    if (qParam === 'low' || qParam === 'medium' || qParam === 'high') {
      return qParam;
    }
  }
  return readSavedQuality(DEFAULT_QUALITY);
}

const INITIAL_HUD: HudSnapshot = {
  phase: 'loading',
  loadingProgress: 0,
  loadingStage: 'Initializing renderer…',
  isEntering: false,
  floor: 1,
  zoneName: 'Reception & Main Exit',
  flashlightOn: true,
  isSprinting: false,
  isCrouching: false,
  isHiding: false,
  hidingPhase: 'none',
  interactKind: 'none',
  keycardsCollected: 0,
  totalKeycards: 3,
  collectedKeycardFloors: [],
  progressionTier: 0,
  escapeCountdownSeconds: null,
  escapeCountdownMax: null,
  promptText: null,
  snakeAlertState: 'search',
  snakeObserved: false,
  snakeProximity: 0,
  swallowProgress: 0,
  capturePhase: 'inactive',
  captureDarkness: 0,
  captureBiteFlash: 0,
  elapsedSeconds: 0,
  bestEscapeSeconds: null,
  playerMapX: 0,
  playerMapZ: 42,
  playerYaw: Math.PI,
  pointerLocked: false,
  statusBanner: null,
  elevator: {
    insideCabin: false,
    currentFloor: 1,
    displayFloor: 1,
    targetFloor: 1,
    phase: 'idle',
    doorsOpen: true,
  },
  touchMode: detectTouchDevice(),
  quality: getInitialQuality(),
  muted: false,
};

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<GameEngine | null>(null);

  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [contextLost, setContextLost] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);

  const handleToggleMap = useCallback(() => {
    setMapOpen((prev) => {
      const next = !prev;
      if (next && document.pointerLockElement) {
        document.exitPointerLock();
      }
      return next;
    });
  }, []);

  useEffect(() => {
    if (hud.phase !== 'playing') {
      setMapOpen(false);
    }
  }, [hud.phase]);

  useEffect(() => {
    if (!mapOpen) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        setMapOpen(false);
      }
    };
    window.addEventListener('keydown', onEsc, true);
    return () => window.removeEventListener('keydown', onEsc, true);
  }, [mapOpen]);

  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;

    const startQuality = getInitialQuality();

    const engine = new GameEngine(
      mount,
      startQuality,
      INITIAL_HUD.touchMode,
      (snapshot) => setHud(snapshot),
      (lost) => setContextLost(lost),
      () => handleToggleMap()
    );
    engineRef.current = engine;

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, [handleToggleMap]);

  const showcaseParam =
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('showcase') : null;
  const hideHudForStudioShowcase =
    showcaseParam === 'front' ||
    showcaseParam === 'face' ||
    showcaseParam === 'side' ||
    showcaseParam === 'full' ||
    showcaseParam === 'school' ||
    showcaseParam === 'corridor' ||
    showcaseParam === 'player_stairs' ||
    showcaseParam === 'snake_stairs';

  const handleStart = useCallback(() => {
    setMapOpen(false);
    engineRef.current?.startNewGame();
  }, []);

  const handleResume = useCallback(() => {
    engineRef.current?.resumeGame();
  }, []);

  const handlePause = useCallback(() => {
    setMapOpen(false);
    engineRef.current?.pauseGame();
  }, []);

  const handleReturnTitle = useCallback(() => {
    setMapOpen(false);
    engineRef.current?.returnToTitle();
  }, []);

  const handleChangeQuality = useCallback((q: GraphicsQuality) => {
    engineRef.current?.setQuality(q);
  }, []);

  const handleToggleTouch = useCallback((enabled: boolean) => {
    engineRef.current?.setTouchMode(enabled);
  }, []);

  const handleToggleMute = useCallback(() => {
    engineRef.current?.toggleMute();
  }, []);

  const handleInteract = useCallback(() => {
    engineRef.current?.triggerInteract();
  }, []);

  const handleJump = useCallback(() => {
    engineRef.current?.triggerJump();
  }, []);

  const handleToggleCrouch = useCallback(() => {
    engineRef.current?.toggleCrouch();
  }, []);

  const handleToggleFlashlight = useCallback(() => {
    engineRef.current?.toggleFlashlight();
  }, []);

  const handleTouchMove = useCallback((x: number, y: number, sprint: boolean) => {
    engineRef.current?.setTouchMove(x, y, sprint);
  }, []);

  const handleTouchLook = useCallback((dx: number, dy: number) => {
    engineRef.current?.addTouchLook(dx, dy);
  }, []);

  const handleSelectElevatorFloor = useCallback((floor: 1 | 2 | 3) => {
    engineRef.current?.selectElevatorFloor(floor);
  }, []);

  const handleToggleElevatorDoors = useCallback(() => {
    engineRef.current?.toggleElevatorDoors();
  }, []);

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#07090b]">
      {/* Isolated WebGL Canvas Container */}
      <div ref={canvasMountRef} className="absolute inset-0 h-full w-full" />

      {contextLost && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#07090b]/95 p-6 text-center">
          <div className="max-w-sm rounded-lg border border-white/15 bg-[#0c1016] p-6">
            <h2 className="font-display text-xl font-bold text-zinc-100">
              Graphics Context Interrupted
            </h2>
            <p className="mt-2 text-sm text-zinc-400">
              Waiting for WebGL graphics context recovery.
            </p>
          </div>
        </div>
      )}

      {hud.phase === 'loading' && (
        <LoadingScreen
          progress={hud.loadingProgress}
          stage={hud.loadingStage}
          isEntering={hud.isEntering}
        />
      )}

      {hud.phase === 'title' && (
        <TitleScreen
          quality={hud.quality}
          touchMode={hud.touchMode}
          muted={hud.muted}
          isEntering={hud.isEntering}
          bestEscapeSeconds={hud.bestEscapeSeconds}
          onStart={handleStart}
          onChangeQuality={handleChangeQuality}
          onToggleTouch={handleToggleTouch}
          onToggleMute={handleToggleMute}
        />
      )}

      {hud.phase === 'playing' && !hideHudForStudioShowcase && (
        <GameHUD
          hud={hud}
          onPause={handlePause}
          onOpenMap={handleToggleMap}
          onToggleMute={handleToggleMute}
          onInteract={handleInteract}
          onJump={handleJump}
          onToggleCrouch={handleToggleCrouch}
          onToggleFlashlight={handleToggleFlashlight}
          onTouchMove={handleTouchMove}
          onTouchLook={handleTouchLook}
          onSelectElevatorFloor={handleSelectElevatorFloor}
          onToggleElevatorDoors={handleToggleElevatorDoors}
        />
      )}

      {hud.phase === 'playing' && mapOpen && (
        <SchoolMapModal hud={hud} onClose={() => setMapOpen(false)} />
      )}

      {(hud.phase === 'paused' || hud.phase === 'swallowed' || hud.phase === 'escaped') && (
        <PauseModal
          hud={hud}
          onResume={handleResume}
          onRestart={handleStart}
          onReturnTitle={handleReturnTitle}
          onChangeQuality={handleChangeQuality}
          onToggleTouch={handleToggleTouch}
          onToggleMute={handleToggleMute}
        />
      )}
    </div>
  );
}
