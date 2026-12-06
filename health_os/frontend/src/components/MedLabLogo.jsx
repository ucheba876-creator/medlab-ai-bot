import React from "react";

const SIZE_MAP = {
  sm: { w: 34, h: 22, text: "text-[18px]", sub: "text-[10px]", gap: "gap-2" },
  md: { w: 42, h: 27, text: "text-[21px]", sub: "text-[11px]", gap: "gap-2.5" },
  lg: { w: 52, h: 33, text: "text-2xl", sub: "text-xs", gap: "gap-3" },
};

/**
 * Официальный знак MedLab (+ переходящий в M) без фоновой подложки,
 * адаптированный под светлую (#2E6F40) и тёмную (#45B36B) темы.
 */
export default function MedLabLogo({ size = "md", subtitle = "" }) {
  const cfg = SIZE_MAP[size] || SIZE_MAP.md;

  return (
    <div className={`inline-flex items-center ${cfg.gap} select-none`}>
      <svg
        width={cfg.w}
        height={cfg.h}
        viewBox="0 0 100 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0 text-brand"
      >
        {/* Левый контур: медицинский плюс (+), переходящий в первую диагональ M */}
        <path
          d="M22.6 9.4C22.6 3.9 26.8 0 32.2 0C35.5 0 38.4 1.3 40.6 3.7L65.4 31.1C67.7 33.6 67.6 37.3 65.2 39.8L59.4 45.6C57.1 47.9 53.5 47.7 51.4 45.3L41.4 33.6V54.6C41.4 59.8 37.2 63.7 32.0 63.7C26.8 63.7 22.6 59.8 22.6 54.6V41.8H8.6C3.5 41.8 0 37.8 0 32.0C0 26.2 3.5 22.2 8.6 22.2H22.6V9.4Z"
          fill="currentColor"
        />
        {/* Правый контур: вторая вершина и правая опорная ножка M */}
        <path
          d="M64.0 2.2C66.3 0.6 68.9 0 71.7 0C75.7 0 79.1 2.0 81.2 5.9L99.2 43.4C100.3 45.6 99.2 47.0 96.8 47.0H82.4C79.8 47.0 78.1 45.6 76.7 43.1L71.2 32.6L56.9 14.7C55.1 12.4 55.3 9.2 57.5 7.2L64.0 2.2Z"
          fill="currentColor"
        />
      </svg>

      <div className="leading-none">
        <div
          className={`${cfg.text} font-bold tracking-[-0.025em] text-ink`}
        >
          MedLab
        </div>
        {subtitle && (
          <div className={`${cfg.sub} font-normal text-ink-muted mt-1`}>
            {subtitle}
          </div>
        )}
      </div>
    </div>
  );
}
