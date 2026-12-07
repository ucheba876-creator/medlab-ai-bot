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

export function CloseIcon({ size = 15, className = "" }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...baseProps}>
      <path d="M6 6l12 12M18 6 6 18" />
    </svg>
  );
}

export function PanelEnergyIcon({ size = 16, className = "" }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...baseProps}>
      <path d="M13 2.8 5.5 13.5h5.8L10.5 21.2 18.5 10.5h-5.8L13 2.8Z" />
    </svg>
  );
}

export function PanelSleepThyroidIcon({ size = 16, className = "" }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...baseProps}>
      <path d="M19.8 14.5A7.8 7.8 0 0 1 9.5 4.2a7.8 7.8 0 1 0 10.3 10.3Z" />
      <path d="M17.5 4.5v3M16 6h3" />
    </svg>
  );
}

export function PanelMetabolismIcon({ size = 16, className = "" }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...baseProps}>
      <path d="M12 3.2c-3.9 4.5-6.2 7.8-6.2 11a6.2 6.2 0 0 0 12.4 0c0-3.2-2.3-6.5-6.2-11Z" />
      <path d="M9.5 14.5h5M12 12v5" />
    </svg>
  );
}

export function PanelImmunityIcon({ size = 16, className = "" }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...baseProps}>
      <path d="M12 3 5 5.8v5.5c0 4.6 3 8.1 7 9.7 4-1.6 7-5.1 7-9.7V5.8L12 3Z" />
      <path d="M12 8.8v5.4M9.3 11.5h5.4" />
    </svg>
  );
}

export function DoctorCheckupIcon({ size = 16, className = "" }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...baseProps}>
      <path d="M6 4v5a4 4 0 0 0 8 0V4" />
      <path d="M4.5 4h3M12.5 4h3" />
      <path d="M10 13v2.5a4.5 4.5 0 0 0 9 0V13" />
      <circle cx="19" cy="11.5" r="1.8" />
    </svg>
  );
}

export function SparkRuleIcon({ size = 16, className = "" }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...baseProps}>
      <path d="m12 3 1.9 4.9L18.8 9.8l-4.9 1.9L12 16.6l-1.9-4.9L5.2 9.8l4.9-1.9L12 3Z" />
      <path d="M18.5 16.5v3.5M16.75 18.25h3.5" />
    </svg>
  );
}

export function TrendCompareIcon({ size = 16, className = "" }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...baseProps}>
      <path d="m3.5 15.5 5-5 3.8 3.8 7.2-7.3" />
      <path d="M14.5 7h5v5" />
    </svg>
  );
}

export function BookCatalogIcon({ size = 15, className = "" }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} {...baseProps}>
      <path d="M4.5 5.5A2.5 2.5 0 0 1 7 3h12.5v16.5H7a2.5 2.5 0 0 0-2.5 2V5.5Z" />
      <path d="M4.5 19.5A2.5 2.5 0 0 1 7 17h12.5" />
      <path d="M8.5 7.5h7M8.5 11h5" />
    </svg>
  );
}

/**
 * Контрастные векторные иконки наград серии (3 / 7 / 14 / 30 дней),
 * чётко видимые как в светлой, так и в тёмной теме.
 */
export function MilestoneBadgeIcon({
  kind = "spark",
  days = 0,
  unlocked = false,
  size = 18,
}) {
  const key = String(kind || "").toLowerCase();
  const numDays = Number(days) || 0;
  const strokeColor = unlocked ? "currentColor" : "currentColor";
  const fillTone = unlocked ? "currentColor" : "none";
  const fillAlpha = unlocked ? "0.22" : "0";

  if (key === "spark" || key === "streak_3" || numDays === 3) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke={strokeColor}
        strokeWidth="1.95"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path
          d="M12 2.8c0 0-5.8 5.8-5.8 11.1a5.8 5.8 0 0 0 11.6 0c0-3.4-2.1-6.8-5.8-11.1Z"
          fill={fillTone}
          fillOpacity={fillAlpha}
        />
        <path
          d="M12 11.2c0 0-2.1 2.2-2.1 4.1a2.1 2.1 0 0 0 4.2 0c0-1.9-2.1-4.1-2.1-4.1Z"
          fill={unlocked ? "currentColor" : "none"}
          fillOpacity={unlocked ? "0.45" : "0"}
        />
      </svg>
    );
  }

  if (key === "shield" || key === "streak_7" || numDays === 7) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke={strokeColor}
        strokeWidth="1.95"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path
          d="M12 3 5 5.8v5.5c0 4.6 3 8.1 7 9.7 4-1.6 7-5.1 7-9.7V5.8L12 3Z"
          fill={fillTone}
          fillOpacity={fillAlpha}
        />
        <path d="m9 12.1 2.1 2.1 4-4" />
      </svg>
    );
  }

  if (key === "star" || key === "streak_14" || numDays === 14) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke={strokeColor}
        strokeWidth="1.95"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <polygon
          points="12 3.1 14.8 8.7 21 9.6 16.5 13.9 17.6 20.1 12 17.1 6.4 20.1 7.5 13.9 3 9.6 9.2 8.7 12 3.1"
          fill={fillTone}
          fillOpacity={fillAlpha}
        />
      </svg>
    );
  }

  // 30 дней подряд — корона эталона серии
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={strokeColor}
      strokeWidth="1.95"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path
        d="M3.8 17.5 2.8 7.8l5 3.8L12 5.2l4.2 6.4 5-3.8-1 9.7H3.8Z"
        fill={fillTone}
        fillOpacity={fillAlpha}
      />
      <path d="M4.2 20.2h15.6" />
    </svg>
  );
}
