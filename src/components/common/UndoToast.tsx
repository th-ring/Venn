import React, { useEffect, useRef, useState } from 'react';
import { RotateCcw, X, Check } from 'lucide-react';

interface UndoToastProps {
  message: string | null;
  onUndo: () => void;
  onClose: () => void;
  durationMs?: number;
}

/**
 * Reversible Undo Toast (DIN EN ISO 9241-110 Controllability & Error Tolerance)
 * Allows users to revert automatic configuration adjustments with 1 click.
 */
export const UndoToast: React.FC<UndoToastProps> = ({
  message,
  onUndo,
  onClose,
  durationMs = 8000,
}) => {
  const [isHovered, setIsHovered] = useState(false);
  const [isFocused, setIsFocused] = useState(false);
  const remainingMsRef = useRef<number>(durationMs);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const isPaused = isHovered || isFocused;

  useEffect(() => {
    remainingMsRef.current = durationMs;
    setIsHovered(false);
    setIsFocused(false);
  }, [message, durationMs]);

  useEffect(() => {
    if (!message || isPaused) return;

    const startedAt = Date.now();
    const timer = setTimeout(() => {
      remainingMsRef.current = 0;
      onCloseRef.current();
    }, Math.max(0, remainingMsRef.current));

    return () => {
      clearTimeout(timer);
      const elapsed = Date.now() - startedAt;
      remainingMsRef.current = Math.max(0, remainingMsRef.current - elapsed);
    };
  }, [message, durationMs, isPaused]);

  if (!message) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      onFocus={() => setIsFocused(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setIsFocused(false);
        }
      }}
      className="fixed bottom-[max(1.25rem,calc(env(safe-area-inset-bottom)+0.75rem))] left-1/2 -translate-x-1/2 z-50 overflow-hidden bg-slate-900/95 dark:bg-[#282a2c]/95 text-white backdrop-blur-md px-4 pt-2 pb-2.5 rounded-full shadow-2xl border border-slate-700 dark:border-[#3c4043] flex items-center gap-3 text-xs animate-in fade-in slide-in-from-bottom-4 duration-200 max-w-md w-[90%] sm:w-auto"
    >
      <div className="w-5 h-5 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0">
        <Check className="w-3.5 h-3.5" />
      </div>

      <span className="flex-1 truncate font-medium">{message}</span>

      <button
        type="button"
        onClick={() => {
          onUndo();
          onClose();
        }}
        className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-blue-600 hover:bg-blue-500 text-white font-semibold shadow-xs transition-colors cursor-pointer shrink-0"
      >
        <RotateCcw className="w-3 h-3" />
        <span>Rückgängig</span>
      </button>

      <button
        type="button"
        onClick={onClose}
        aria-label="Benachrichtigung schließen"
        className="text-slate-400 hover:text-white transition-colors p-1 rounded-full hover:bg-white/10 cursor-pointer shrink-0"
      >
        <X className="w-3.5 h-3.5" />
      </button>

      <div
        aria-hidden="true"
        className="pointer-events-none absolute bottom-0 inset-x-4 h-[2px] rounded-full bg-white/15 overflow-hidden"
      >
        <div
          key={`${message}-${durationMs}`}
          className="h-full w-full origin-left bg-sky-400/80 rounded-full"
          style={{
            animation: `venn-countdown ${durationMs}ms linear forwards`,
            animationPlayState: isPaused ? 'paused' : 'running',
          }}
        />
      </div>
    </div>
  );
};
