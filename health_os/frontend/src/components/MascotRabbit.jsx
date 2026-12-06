import React, { useEffect, useRef, useState } from "react";
import { hapticImpact } from "../lib/telegram.js";

const SIZE_PX = {
  xs: 42,
  sm: 54,
  md: 68,
  lg: 88,
};

const VALID_STATES = new Set(["idle", "happy", "thinking", "sleepy", "cooling"]);

/**
 * Белый кролик MedLab — чистый минималистичный персонаж без халата и одежды.
 * Поддерживает два режима композиции:
 * - variant="full": полный сидящий силуэт белого кролика
 * - variant="peek": кролик выглядывает из-за края карточки, опираясь лапками на границу
 */
export default function MascotRabbit({
  state = "idle",
  variant = "full",
  size = "md",
  celebrateSignal = 0,
  interactive = true,
  onTap,
  className = "",
}) {
  const [tapHappy, setTapHappy] = useState(false);
  const [animGeneration, setAnimGeneration] = useState(0);
  const timerRef = useRef(null);

  const normalizedPropState = VALID_STATES.has(state) ? state : "idle";
  const effectiveState = tapHappy ? "happy" : normalizedPropState;
  const px = typeof size === "number" ? size : SIZE_PX[size] || SIZE_PX.md;
  const isPeek = variant === "peek";
  const heightPx = isPeek ? Math.round(px * 0.82) : px;

  function triggerHappyBurst() {
    if (timerRef.current) clearTimeout(timerRef.current);
    setTapHappy(true);
    setAnimGeneration((n) => n + 1);
    timerRef.current = setTimeout(() => {
      setTapHappy(false);
    }, 880);
  }

  useEffect(() => {
    if (celebrateSignal > 0) {
      triggerHappyBurst();
    }
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [celebrateSignal]);

  function handleClick() {
    if (!interactive) return;
    hapticImpact("light");
    triggerHappyBurst();
    onTap?.();
  }

  const isSleepy = effectiveState === "sleepy";
  const isHappy = effectiveState === "happy";
  const isCooling = effectiveState === "cooling";

  const Wrapper = interactive ? "button" : "div";
  const wrapperProps = interactive
    ? {
        type: "button",
        onClick: handleClick,
        "aria-label": "Кролик MedLab",
      }
    : { "aria-hidden": "true" };

  return (
    <Wrapper
      {...wrapperProps}
      className={`mascot-enter mascot-state-${effectiveState} relative inline-flex items-center justify-center select-none shrink-0 focus:outline-none ${
        interactive ? "cursor-pointer" : ""
      } ${className}`}
      style={{ width: px, height: heightPx }}
    >
      <svg
        key={effectiveState === "happy" ? `happy-${animGeneration}` : "steady"}
        width={px}
        height={heightPx}
        viewBox={isPeek ? "0 0 120 98" : "0 0 120 120"}
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="overflow-visible"
      >
        {/* Мягкая тень опоры только для полного силуэта */}
        {!isPeek && (
          <ellipse
            cx="60"
            cy="112"
            rx="24"
            ry="4.2"
            fill="#64748B"
            fillOpacity="0.22"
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
              stroke="#CBD5E1"
              strokeWidth="2"
            />
            <rect
              x="40.5"
              y="15"
              width="7.5"
              height="28"
              rx="3.75"
              fill={isCooling ? "#94A3B8" : "#2E6F40"}
              fillOpacity={isCooling ? "0.18" : "0.16"}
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
              stroke="#CBD5E1"
              strokeWidth="2"
            />
            <rect
              x="72"
              y="15"
              width="7.5"
              height="28"
              rx="3.75"
              fill={isCooling ? "#94A3B8" : "#2E6F40"}
              fillOpacity={isCooling ? "0.18" : "0.16"}
            />
          </g>

          {/* Тело простого белого кролика без одежды (в полном режиме) */}
          {!isPeek && (
            <>
              {/* Маленький пушистый хвостик сбоку */}
              <circle
                cx="84"
                cy="98"
                r="6.5"
                fill="#FFFFFF"
                stroke="#CBD5E1"
                strokeWidth="1.8"
              />
              {/* Мягкое округлое туловище */}
              <path
                d="M38 93C38 80.5 46.8 74 60 74C73.2 74 82 80.5 82 93C82 103.2 74.8 109.5 60 109.5C45.2 109.5 38 103.2 38 93Z"
                fill="#FFFFFF"
                stroke="#CBD5E1"
                strokeWidth="2"
              />
              {/* Светлое пятнышко на грудке */}
              <ellipse
                cx="60"
                cy="92"
                rx="11"
                ry="10"
                fill="#F1F5F2"
              />
              {/* Передние лапки */}
              <ellipse
                cx="49"
                cy="108"
                rx="6.8"
                ry="4"
                fill="#FFFFFF"
                stroke="#CBD5E1"
                strokeWidth="1.9"
              />
              <ellipse
                cx="71"
                cy="108"
                rx="6.8"
                ry="4"
                fill="#FFFFFF"
                stroke="#CBD5E1"
                strokeWidth="1.9"
              />
            </>
          )}

          {/* Округлая голова белого кролика */}
          <rect
            x="29"
            y="39"
            width="62"
            height="45"
            rx="22.5"
            fill="#FFFFFF"
            stroke="#CBD5E1"
            strokeWidth="2"
          />

          {/* Деликатный румянец в тёплых состояниях */}
          {!isCooling && (
            <>
              <ellipse
                cx="39.5"
                cy="65.5"
                rx="4.2"
                ry="2.4"
                fill="#2E6F40"
                fillOpacity={isHappy ? "0.2" : "0.1"}
              />
              <ellipse
                cx="80.5"
                cy="65.5"
                rx="4.2"
                ry="2.4"
                fill="#2E6F40"
                fillOpacity={isHappy ? "0.2" : "0.1"}
              />
            </>
          )}

          {/* Выразительные глаза по 5 состояниям */}
          {isSleepy ? (
            <g className="mascot-eyes-sleepy">
              <path
                d="M42.5 60.5C44.2 63 48.3 63 50 60.5"
                stroke="#334155"
                strokeWidth="2.2"
                strokeLinecap="round"
              />
              <path
                d="M70 60.5C71.7 63 75.8 63 77.5 60.5"
                stroke="#334155"
                strokeWidth="2.2"
                strokeLinecap="round"
              />
            </g>
          ) : isHappy ? (
            <g className="mascot-eyes-happy">
              <path
                d="M42.5 61.5C44.3 58 48.2 58 50 61.5"
                stroke="#1C1F1D"
                strokeWidth="2.3"
                strokeLinecap="round"
              />
              <path
                d="M70 61.5C71.8 58 75.7 58 77.5 61.5"
                stroke="#1C1F1D"
                strokeWidth="2.3"
                strokeLinecap="round"
              />
            </g>
          ) : (
            <g className="mascot-eyes-open">
              <g className="mascot-pupils">
                <circle
                  cx="46.5"
                  cy="59.5"
                  r="3.5"
                  fill={isCooling ? "#475569" : "#1C1F1D"}
                />
                <circle cx="47.8" cy="58.1" r="1.1" fill="#FFFFFF" />

                <circle
                  cx="73.5"
                  cy="59.5"
                  r="3.5"
                  fill={isCooling ? "#475569" : "#1C1F1D"}
                />
                <circle cx="74.8" cy="58.1" r="1.1" fill="#FFFFFF" />
              </g>
              {isCooling && (
                <>
                  <line
                    x1="42.5"
                    y1="56.2"
                    x2="50.5"
                    y2="57.1"
                    stroke="#94A3B8"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                  />
                  <line
                    x1="77.5"
                    y1="56.2"
                    x2="69.5"
                    y2="57.1"
                    stroke="#94A3B8"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                  />
                </>
              )}
            </g>
          )}

          {/* Аккуратный носик и спокойная мордочка кролика */}
          <ellipse
            cx="60"
            cy="64.2"
            rx="2.6"
            ry="1.8"
            fill={isCooling ? "#64748B" : "#2E6F40"}
          />
          {isHappy ? (
            <path
              d="M55.8 68C57.2 70.3 62.8 70.3 64.2 68"
              stroke="#334155"
              strokeWidth="1.9"
              strokeLinecap="round"
            />
          ) : isCooling ? (
            <line
              x1="57.5"
              y1="68.8"
              x2="62.5"
              y2="68.8"
              stroke="#64748B"
              strokeWidth="1.7"
              strokeLinecap="round"
            />
          ) : (
            <path
              d="M57 68.4C58.2 69.6 61.8 69.6 63 68.4"
              stroke="#475569"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
          )}

          {/* В режиме peek лапки лежат поверх кромки карточки */}
          {isPeek && (
            <>
              <rect
                x="37"
                y="79"
                width="14"
                height="9.5"
                rx="4.75"
                fill="#FFFFFF"
                stroke="#CBD5E1"
                strokeWidth="1.9"
              />
              <rect
                x="69"
                y="79"
                width="14"
                height="9.5"
                rx="4.75"
                fill="#FFFFFF"
                stroke="#CBD5E1"
                strokeWidth="1.9"
              />
            </>
          )}
        </g>
      </svg>
    </Wrapper>
  );
}
