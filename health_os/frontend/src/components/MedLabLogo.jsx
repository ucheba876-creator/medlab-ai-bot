import React from "react";

const SIZE_MAP = {
  sm: { box: 28, text: "text-[15px]", sub: "text-[10px]" },
  md: { box: 32, text: "text-base", sub: "text-[11px]" },
  lg: { box: 40, text: "text-xl", sub: "text-xs" },
};

export default function MedLabLogo({ size = "md", subtitle = "" }) {
  const cfg = SIZE_MAP[size] || SIZE_MAP.md;

  return (
    <div className="inline-flex items-center gap-2.5 select-none">
      <svg
        width={cfg.box}
        height={cfg.box}
        viewBox="0 0 36 36"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        {/* Мягкая подложка знака */}
        <rect
          x="1"
          y="1"
          width="34"
          height="34"
          rx="10"
          fill="#F0FDFA"
          stroke="#CCFBF1"
          strokeWidth="1"
        />
        {/* Скруглённое кольцо здоровья */}
        <circle
          cx="18"
          cy="18"
          r="10.75"
          stroke="#0F766E"
          strokeWidth="2.15"
          strokeLinecap="round"
          strokeDasharray="58 10"
          transform="rotate(-38 18 18)"
        />
        {/* Минималистичная линия пульса внутри кольца */}
        <path
          d="M11.2 18.2H14.4L16.3 14.3L19.1 21.7L21.1 17.2L22.3 18.2H24.8"
          stroke="#0F766E"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>

      <div className="leading-tight">
        <div className={`${cfg.text} font-semibold tracking-tight text-slate-900`}>
          MedLab
        </div>
        {subtitle && (
          <div className={`${cfg.sub} font-normal text-slate-500 mt-0.5`}>
            {subtitle}
          </div>
        )}
      </div>
    </div>
  );
}
