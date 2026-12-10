import React from "react";

const SIZE_PX = {
  xs: 40,
  sm: 50,
  md: 62,
  lg: 78,
};

/**
 * Сдержанный минималистичный символ бренда MedLab — белый кролик с плавными
 * 2D CSS/SVG микроанимациями (дыхание, лёгкое движение ушей, моргание) и
 * аккуратной визуальной синхронизацией со статусом дня (calm | tired | energetic).
 * Строго без детской мишуры и без появления во вкладке «Анализы».
 */
export default function MascotRabbit({
  variant = "full",
  mood = "calm", // "calm" | "tired" | "energetic"
  size = "md",
  backdrop = true,
  className = "",
}) {
  const px = typeof size === "number" ? size : SIZE_PX[size] || SIZE_PX.md;
  const isPeek = variant === "peek";
  const heightPx = isPeek ? Math.round(px * 0.82) : px;

  const safeMood =
    mood === "tired" || mood === "energetic" ? mood : "calm";

  const strokeColor = safeMood === "tired" ? "#848F88" : "#738D7B";
  const innerEarColor = safeMood === "tired" ? "#6C7D72" : "#2E6F40";

  const backdropTone =
    safeMood === "tired"
      ? "bg-app-subtle border-app-line"
      : safeMood === "energetic"
      ? "bg-brand-soft border-brand/45"
      : "bg-brand-soft/85 border-brand-border/80";

  return (
    <div
      aria-hidden="true"
      className={`mascot-enter mascot-state-${safeMood} relative inline-flex items-center justify-center select-none shrink-0 ${
        !isPeek && backdrop ? `rounded-2xl border p-1.5 ${backdropTone}` : ""
      } ${className}`}
      style={{
        width: !isPeek && backdrop ? px + 10 : px,
        height: !isPeek && backdrop ? heightPx + 10 : heightPx,
      }}
    >
      {isPeek && (
        <span
          className={`pointer-events-none absolute inset-x-1.5 top-1 bottom-2 rounded-full border -z-10 transition-colors duration-300 ${
            safeMood === "tired"
              ? "bg-app-subtle/90 border-app-line"
              : safeMood === "energetic"
              ? "bg-brand-soft/95 border-brand/35"
              : "bg-brand-soft/75 border-brand-border/55"
          }`}
          aria-hidden="true"
        />
      )}

      <svg
        width={px}
        height={heightPx}
        viewBox={isPeek ? "0 0 120 98" : "0 0 120 120"}
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="overflow-visible drop-shadow-[0_2px_4px_rgba(28,31,29,0.08)]"
      >
        {!isPeek && (
          <ellipse
            cx="60"
            cy="112"
            rx="23"
            ry="3.8"
            fill="#4E5751"
            fillOpacity="0.18"
          />
        )}

        <g className="mascot-body-group">
          {/* Левое ухо */}
          <g className="mascot-ear-left">
            <rect
              x="36"
              y="8"
              width="16.5"
              height="44"
              rx="8.25"
              fill="#FFFFFF"
              stroke={strokeColor}
              strokeWidth="2.2"
            />
            <rect
              x="40.5"
              y="15"
              width="7.5"
              height="28"
              rx="3.75"
              fill={innerEarColor}
              fillOpacity={safeMood === "energetic" ? "0.22" : "0.15"}
            />
          </g>

          {/* Правое ухо */}
          <g className="mascot-ear-right">
            <rect
              x="67.5"
              y="8"
              width="16.5"
              height="44"
              rx="8.25"
              fill="#FFFFFF"
              stroke={strokeColor}
              strokeWidth="2.2"
            />
            <rect
              x="72"
              y="15"
              width="7.5"
              height="28"
              rx="3.75"
              fill={innerEarColor}
              fillOpacity={safeMood === "energetic" ? "0.22" : "0.15"}
            />
          </g>

          {/* Силуэт тела в полном режиме */}
          {!isPeek && (
            <>
              <circle
                cx="84"
                cy="98"
                r="6.5"
                fill="#FFFFFF"
                stroke={strokeColor}
                strokeWidth="2"
              />
              <path
                d="M38 93C38 80.5 46.8 74 60 74C73.2 74 82 80.5 82 93C82 103.2 74.8 109.5 60 109.5C45.2 109.5 38 103.2 38 93Z"
                fill="#FFFFFF"
                stroke={strokeColor}
                strokeWidth="2.2"
              />
              <ellipse cx="60" cy="92" rx="11" ry="10" fill="#EFF4F0" />
              <ellipse
                cx="49"
                cy="108"
                rx="6.8"
                ry="4"
                fill="#FFFFFF"
                stroke={strokeColor}
                strokeWidth="2"
              />
              <ellipse
                cx="71"
                cy="108"
                rx="6.8"
                ry="4"
                fill="#FFFFFF"
                stroke={strokeColor}
                strokeWidth="2"
              />
            </>
          )}

          {/* Округлая голова с контрастным контуром */}
          <rect
            x="29"
            y="39"
            width="62"
            height="45"
            rx="22.5"
            fill="#FFFFFF"
            stroke={strokeColor}
            strokeWidth="2.2"
          />

          {/* Глаза, синхронизированные со статусом дня */}
          <g className="mascot-eyes-open">
            {safeMood === "tired" ? (
              <>
                <circle cx="46.5" cy="60.4" r="3" fill="#2A302C" />
                <path
                  d="M42.4 58.6C44.2 59.8 48.8 59.8 50.6 58.6"
                  stroke="#FFFFFF"
                  strokeWidth="2.6"
                  strokeLinecap="round"
                />
                <path
                  d="M42.6 58.9C44.4 59.9 48.6 59.9 50.4 58.9"
                  stroke="#4E5751"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                />

                <circle cx="73.5" cy="60.4" r="3" fill="#2A302C" />
                <path
                  d="M69.4 58.6C71.2 59.8 75.8 59.8 77.6 58.6"
                  stroke="#FFFFFF"
                  strokeWidth="2.6"
                  strokeLinecap="round"
                />
                <path
                  d="M69.6 58.9C71.4 59.9 75.6 59.9 77.4 58.9"
                  stroke="#4E5751"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                />
              </>
            ) : (
              <>
                <circle
                  cx="46.5"
                  cy="59.3"
                  r={safeMood === "energetic" ? "3.5" : "3.3"}
                  fill="#1C1F1D"
                />
                <circle cx="47.7" cy="58" r="1.1" fill="#FFFFFF" />

                <circle
                  cx="73.5"
                  cy="59.3"
                  r={safeMood === "energetic" ? "3.5" : "3.3"}
                  fill="#1C1F1D"
                />
                <circle cx="74.7" cy="58" r="1.1" fill="#FFFFFF" />
              </>
            )}
          </g>

          {/* Носик и сдержанная линия мордочки */}
          <ellipse cx="60" cy="64.2" rx="2.5" ry="1.7" fill={innerEarColor} />
          {safeMood === "tired" ? (
            <path
              d="M57.6 69.2H62.4"
              stroke="#5A635D"
              strokeWidth="1.7"
              strokeLinecap="round"
            />
          ) : safeMood === "energetic" ? (
            <path
              d="M56.5 68.2C58.1 70 61.9 70 63.5 68.2"
              stroke="#2E6F40"
              strokeWidth="1.85"
              strokeLinecap="round"
            />
          ) : (
            <path
              d="M57.2 68.5C58.4 69.5 61.6 69.5 62.8 68.5"
              stroke="#4E5751"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
          )}

          {/* Лапки на кромке карточки в режиме peek */}
          {isPeek && (
            <>
              <rect
                x="37"
                y="79"
                width="14"
                height="9.5"
                rx="4.75"
                fill="#FFFFFF"
                stroke={strokeColor}
                strokeWidth="2"
              />
              <rect
                x="69"
                y="79"
                width="14"
                height="9.5"
                rx="4.75"
                fill="#FFFFFF"
                stroke={strokeColor}
                strokeWidth="2"
              />
            </>
          )}
        </g>
      </svg>
    </div>
  );
}
