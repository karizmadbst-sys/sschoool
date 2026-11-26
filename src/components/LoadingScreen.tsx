import React from 'react';

interface LoadingScreenProps {
  progress: number;
  stage: string;
  isEntering: boolean;
}

export const LoadingScreen: React.FC<LoadingScreenProps> = ({
  progress,
  stage,
  isEntering,
}) => {
  const clamped = Math.max(0, Math.min(100, Math.round(progress)));

  return (
    <div className="fixed inset-0 z-40 flex flex-col items-center justify-center bg-[#070a0f] px-6 text-center">
      <div className="w-full max-w-md rounded-lg border border-white/10 bg-[#0c1017] p-7 shadow-2xl">
        <div className="text-[11px] font-medium tracking-[0.22em] text-amber-400/90 uppercase">
          {isEntering ? 'Entering Blackwood Academy' : 'Preparing School Complex'}
        </div>
        <h2 className="font-display mt-2 text-2xl font-bold tracking-[0.12em] text-zinc-100">
          SNAKE: THE SCHOOL
        </h2>

        <div className="mt-6">
          <div className="mb-2 flex items-center justify-between text-xs text-zinc-300">
            <span className="truncate pr-3 text-zinc-300">{stage}</span>
            <span className="font-mono-num font-semibold text-amber-400">{clamped}%</span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-sm bg-zinc-800">
            <div
              className="h-full bg-amber-500 transition-[width] duration-150"
              style={{ width: `${clamped}%` }}
            />
          </div>
        </div>
      </div>
    </div>
  );
};
