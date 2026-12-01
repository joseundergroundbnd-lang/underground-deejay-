import React, { useRef } from 'react';

interface RotaryKnobProps {
  label: string;
  value: number; // normalized -1 to +1 or 0 to 1
  min: number;
  max: number;
  defaultValue?: number;
  accentColor?: string;
  size?: number;
  displayValue?: string;
  onChange: (nextValue: number) => void;
}

export const RotaryKnob: React.FC<RotaryKnobProps> = ({
  label,
  value,
  min,
  max,
  defaultValue = 0,
  accentColor = '#CCFF00',
  size = 42,
  displayValue,
  onChange,
}) => {
  const dragStartY = useRef<number | null>(null);
  const dragStartVal = useRef<number>(value);

  const ratio = Math.max(0, Math.min(1, (value - min) / (max - min)));
  const angleDeg = -135 + ratio * 270;

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStartY.current = e.clientY;
    dragStartVal.current = value;
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragStartY.current === null) return;
    const deltaY = dragStartY.current - e.clientY;
    const sensitivity = (max - min) / 110;
    const next = Math.max(min, Math.min(max, dragStartVal.current + deltaY * sensitivity));
    onChange(Math.round(next * 100) / 100);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragStartY.current !== null) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      dragStartY.current = null;
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = (max - min) / 20;
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
      e.preventDefault();
      onChange(Math.min(max, Math.round((value + step) * 100) / 100));
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
      e.preventDefault();
      onChange(Math.max(min, Math.round((value - step) * 100) / 100));
    } else if (e.key === 'Home') {
      e.preventDefault();
      onChange(defaultValue);
    }
  };

  const isCentered = Math.abs(value - defaultValue) < 0.03;

  const isCompact = size <= 28;

  return (
    <div className={`flex flex-col items-center select-none ${isCompact ? 'gap-0.5' : 'gap-1'}`}>
      <div
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={Math.round(value * 100) / 100}
        title={`${label} (doble clic para centrar)`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onDoubleClick={() => onChange(defaultValue)}
        onKeyDown={handleKeyDown}
        style={{ width: size, height: size }}
        className="relative flex cursor-ns-resize items-center justify-center rounded-full bg-[#101018] p-0.5 shadow-inner ring-1 ring-white/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#CCFF00]"
      >
        {/* Outer indicator ring */}
        <svg
          width={size}
          height={size}
          viewBox="0 0 44 44"
          className="pointer-events-none absolute inset-0"
          aria-hidden="true"
        >
          <circle
            cx="22"
            cy="22"
            r="19"
            fill="none"
            stroke="rgba(255,255,255,0.08)"
            strokeWidth="2.4"
            strokeDasharray="89.5 120"
            strokeDashoffset="-15"
            transform="rotate(135 22 22)"
          />
          <circle
            cx="22"
            cy="22"
            r="19"
            fill="none"
            stroke={isCentered ? 'rgba(255,255,255,0.28)' : accentColor}
            strokeWidth="2.6"
            strokeDasharray={`${Math.max(4, ratio * 89.5)} 120`}
            strokeDashoffset="-15"
            transform="rotate(135 22 22)"
          />
        </svg>

        {/* Knurled metallic cap */}
        <div
          style={{
            width: Math.max(14, size - 8),
            height: Math.max(14, size - 8),
            transform: `rotate(${angleDeg}deg)`,
          }}
          className="relative rounded-full border border-white/20 bg-gradient-to-b from-[#2f333d] to-[#17191f] shadow-md transition-transform duration-75"
        >
          <span
            style={{ backgroundColor: isCentered ? '#e5e7eb' : accentColor }}
            className={`absolute top-0.5 left-1/2 w-0.5 -translate-x-1/2 rounded-full ${
              isCompact ? 'h-1.5' : 'h-2'
            }`}
          />
        </div>
      </div>
      <span
        className={`font-semibold tracking-wider text-neutral-400 leading-none ${
          isCompact ? 'text-[8px]' : 'text-[9px]'
        }`}
      >
        {label}
      </span>
      {displayValue && (
        <span className="font-mono text-[8px] tabular-nums text-neutral-500">
          {displayValue}
        </span>
      )}
    </div>
  );
};
