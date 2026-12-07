import React from "react";

const baseProps = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: "1.85",
  strokeLinecap: "round",
  strokeLinejoin: "round",
  "aria-hidden": "true",
};

export function ChevronRightIcon({ size = 14, className = "" }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...baseProps}>
      <path d="m9 18 6-6-6-6" />
    </svg>
  );
}

export function ChevronDownIcon({ size = 15, className = "" }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...baseProps}>
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

export function ArrowRightIcon({ size = 14, className = "" }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...baseProps}>
      <path d="M5 12h14" />
      <path d="m13 6 6 6-6 6" />
    </svg>
  );
}

export function SlidersIcon({ size = 13, className = "" }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...baseProps}>
      <line x1="4" y1="7" x2="20" y2="7" />
      <line x1="4" y1="17" x2="20" y2="17" />
      <circle cx="9" cy="7" r="2.2" fill="var(--bg-card)" />
      <circle cx="15" cy="17" r="2.2" fill="var(--bg-card)" />
    </svg>
  );
}

export function MoonSphereIcon({ size = 15, className = "" }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...baseProps}>
      <path d="M20.2 14.4A8.2 8.2 0 0 1 9.6 3.8a8.2 8.2 0 1 0 10.6 10.6Z" />
    </svg>
  );
}

export function CalmSphereIcon({ size = 15, className = "" }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...baseProps}>
      <path d="M3 12h4l2.4-5 4.2 10 2.4-5H21" />
    </svg>
  );
}

export function NutritionSphereIcon({ size = 15, className = "" }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...baseProps}>
      <path d="M12 3.5c-3.8 4.4-6 7.6-6 10.6a6 6 0 0 0 12 0c0-3-2.2-6.2-6-10.6Z" />
      <path d="M9.8 15.2a2.6 2.6 0 0 0 2.4 2" />
    </svg>
  );
}

export function ActivitySphereIcon({ size = 15, className = "" }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...baseProps}>
      <path d="M13 4.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3Z" />
      <path d="m7.5 20 2.5-6 2.5 2 2-4.5" />
      <path d="m7 11 3.5-2.5 3 2 3.5-1" />
    </svg>
  );
}

export function TimerIcon({ size = 16, className = "" }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...baseProps}>
      <line x1="10" y1="2.5" x2="14" y2="2.5" />
      <circle cx="12" cy="13.5" r="8" />
      <path d="M12 9.5v4l2.5 1.5" />
    </svg>
  );
}

export function PlayIcon({ size = 13, className = "" }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...baseProps}>
      <polygon points="7 5 19 12 7 19 7 5" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function PauseIcon({ size = 13, className = "" }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...baseProps}>
      <rect x="7" y="5" width="3.5" height="14" rx="1" fill="currentColor" stroke="none" />
      <rect x="13.5" y="5" width="3.5" height="14" rx="1" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function PlusIcon({ size = 14, className = "" }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...baseProps}>
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

export function CheckIcon({ size = 14, className = "" }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...baseProps}>
      <path d="m5 12.5 4.5 4.5L19 7.5" />
    </svg>
  );
}

export function RefreshIcon({ size = 14, className = "" }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...baseProps}>
      <path d="M20 11a8 8 0 1 0 2 5.3" />
      <path d="M20 4v7h-7" />
    </svg>
  );
}

export function ClipboardMedIcon({ size = 16, className = "" }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...baseProps}>
      <rect x="5" y="4" width="14" height="17" rx="2.5" />
      <path d="M9 4.5h6" />
      <path d="M12 10v5M9.5 12.5h5" />
    </svg>
  );
}

export function ChartRiskIcon({ size = 16, className = "" }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...baseProps}>
      <path d="M4 19.5h16" />
      <rect x="6" y="11" width="2.8" height="5.5" rx="0.8" />
      <rect x="10.6" y="7.5" width="2.8" height="9" rx="0.8" />
      <rect x="15.2" y="5" width="2.8" height="11.5" rx="0.8" />
    </svg>
  );
}

export function UploadBlankIcon({ size = 15, className = "" }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...baseProps}>
      <path d="M12 15V4" />
      <path d="m7.5 8.5 4.5-4.5 4.5 4.5" />
      <path d="M4 16.5v2A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5v-2" />
    </svg>
  );
}

export function FileTextIcon({ size = 15, className = "" }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...baseProps}>
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z" />
      <path d="M14 3v5h5" />
      <path d="M9 13h6M9 17h4" />
    </svg>
  );
}

export function CopyIcon({ size = 14, className = "" }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...baseProps}>
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </svg>
  );
}

export function SendIcon({ size = 14, className = "" }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...baseProps}>
      <path d="m21 3-9.5 18-2.8-7.7L1 10.5 21 3Z" />
    </svg>
  );
}

export function InfoIcon({ size = 14, className = "" }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...baseProps}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5" />
      <circle cx="12" cy="7.8" r="0.8" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function LockMiniIcon({ size = 12, className = "" }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...baseProps}>
      <rect x="5.5" y="11" width="13" height="9.5" rx="2" />
      <path d="M8.5 11V7.8a3.5 3.5 0 0 1 7 0V11" />
    </svg>
  );
}

/**
 * Единые векторные иконки наград серии (3 / 7 / 14 / 30 дней),
 * хорошо различимые и в светлой, и в тёмной теме.
 */
export function MilestoneBadgeIcon({ kind = "spark", unlocked = false, size = 18 }) {
  const toneClass = unlocked ? "text-brand" : "text-ink-muted";

  if (kind === "spark" || kind === "streak_3") {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        className={toneClass}
        {...baseProps}
      >
        <path
          d="M12 3.2c0 0-5.4 5.4-5.4 10.4a5.4 5.4 0 0 0 10.8 0c0-3.1-2-6.3-5.4-10.4Z"
          fill={unlocked ? "currentColor" : "none"}
          fillOpacity={unlocked ? "0.18" : "0"}
        />
        <circle
          cx="12"
          cy="14.5"
          r="1.8"
          fill={unlocked ? "currentColor" : "none"}
        />
      </svg>
    );
  }

  if (kind === "shield" || kind === "streak_7") {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        className={toneClass}
        {...baseProps}
      >
        <path
          d="M12 3.2 5.2 6v5.4c0 4.5 2.9 7.9 6.8 9.4 3.9-1.5 6.8-4.9 6.8-9.4V6L12 3.2Z"
          fill={unlocked ? "currentColor" : "none"}
          fillOpacity={unlocked ? "0.18" : "0"}
        />
        <path d="m9.2 12.2 2 2 3.8-3.8" />
      </svg>
    );
  }

  if (kind === "star" || kind === "streak_14") {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        className={toneClass}
        {...baseProps}
      >
        <polygon
          points="12 3.3 14.7 8.8 20.7 9.6 16.3 13.9 17.4 19.9 12 17 6.6 19.9 7.7 13.9 3.3 9.6 9.3 8.8 12 3.3"
          fill={unlocked ? "currentColor" : "none"}
          fillOpacity={unlocked ? "0.18" : "0"}
        />
      </svg>
    );
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      className={toneClass}
      {...baseProps}
    >
      <circle
        cx="12"
        cy="9.8"
        r="5.6"
        fill={unlocked ? "currentColor" : "none"}
        fillOpacity={unlocked ? "0.18" : "0"}
      />
      <path d="m8.8 14.5-1.6 6.2 4.8-2.3 4.8 2.3-1.6-6.2" />
      <path d="m10.3 9.8 1.3 1.3 2.4-2.4" />
    </svg>
  );
}
