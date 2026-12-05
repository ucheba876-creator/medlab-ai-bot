import React, { useEffect, useRef, useState } from "react";
import { hapticImpact } from "../lib/telegram.js";

const SIZE_PX = {
  xs: 44,
  sm: 54,
  md: 72,
  lg: 92,
};

const VALID_STATES = new Set(["idle", "happy", "thinking", "sleepy", "cooling"]);

/**
 * Белый лабораторный кролик MedLab — векторный маскот с 5 состояниями:
 * - idle: уши стоят, мягкое дыхание и редкое моргание
 * - happy: короткий пружинистый подпрыг и движение ушей (после чек-ина, таймера или нажатия)
 * - thinking: переводит взгляд и слегка шевелит ушами во время подготовки ответа
 * - sleepy: прикрытые веки и спокойное дыхание (вечером или при недосыпе)
 * - cooling: чуть приглушённый оттенок и опущенные уши, когда давно не было отметок
 */
export default function MascotRabbit({
  state = "idle",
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

  function triggerHappyBurst() {
    if (timerRef.current) clearTimeout(timerRef.current);
    setTapHappy(true);
    setAnimGeneration((n) => n + 1);
    timerRef.current = setTimeout(() => {
      setTapHappy(false);
    }, 900);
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
        "aria-label": "Маскот MedLab",
      }
    : { "aria-hidden": "true" };

  return (
    <Wrapper
      {...wrapperProps}
      className={`mascot-enter mascot-state-${effectiveState} relative inline-flex items-center justify-center select-none shrink-0 focus:outline-none ${
        interactive ? "cursor-pointer" : ""
      } ${className}`}
      style={{ width: px, height: px }}
    >
      <svg
        key={effectiveState === "happy" ? `happy-${animGeneration}` : "steady"}
        width={px}
        height={px}
        viewBox="0 0 120 120"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="overflow-visible"
      >
        {/* Мягкая тень опоры */}
        <ellipse
          cx="60"
          cy="110"
          rx="27"
          ry="4.5"
          fill="#CBD5E1"
          fillOpacity="0.45"
          className="mascot-ground-shadow"
        />

        <g className="mascot-body-group">
          {/* Левое ухо */}
          <g className="mascot-ear-left">
            <rect
              x="35"
              y="10"
              width="17"
              height="44"
              rx="8.5"
              fill="#FFFFFF"
              stroke="#CBD5E1"
              strokeWidth="2"
            />
            <rect
              x="39.5"
              y="16.5"
              width="8"
              height="29"
              rx="4"
              fill="#0F766E"
              fillOpacity={isCooling ? "0.08" : "0.14"}
            />
          </g>

          {/* Правое ухо */}
          <g className="mascot-ear-right">
            <rect
              x="68"
              y="10"
              width="17"
              height="44"
              rx="8.5"
              fill="#FFFFFF"
              stroke="#CBD5E1"
              strokeWidth="2"
            />
            <rect
              x="72.5"
              y="16.5"
              width="8"
              height="29"
              rx="4"
              fill="#0F766E"
              fillOpacity={isCooling ? "0.08" : "0.14"}
            />
          </g>

          {/* Белый лабораторный халат / корпус */}
          <path
            d="M33 96C33 82.8 43.2 75 60 75C76.8 75 87 82.8 87 96V104C87 106.8 84.8 109 82 109H38C35.2 109 33 106.8 33 104V96Z"
            fill="#FFFFFF"
            stroke="#CBD5E1"
            strokeWidth="2"
          />

          {/* Бирюзово-шалфейный воротник и медицинский бейдж (#0F766E) */}
          <path
            d="M50 76.5L60 88.5L70 76.5"
            stroke="#0F766E"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <line
            x1="60"
            y1="88.5"
            x2="60"
            y2="108"
            stroke="#E2E8F0"
            strokeWidth="1.8"
          />
          {/* Аккуратный значок на лацкане халата */}
          <rect
            x="66.5"
            y="89.5"
            width="10"
            height="6.5"
            rx="2"
            fill="#0F766E"
            fillOpacity={isCooling ? "0.65" : "0.92"}
          />

          {/* Голова кролика */}
          <rect
            x="29"
            y="40"
            width="62"
            height="44"
            rx="22"
            fill="#FFFFFF"
            stroke="#CBD5E1"
            strokeWidth="2"
          />

          {/* Деликатный тёплый акцент на щеках в активных состояниях */}
          {!isCooling && (
            <>
              <ellipse
                cx="39.5"
                cy="65.5"
                rx="4.2"
                ry="2.5"
                fill="#0F766E"
                fillOpacity={isHappy ? "0.18" : "0.09"}
              />
              <ellipse
                cx="80.5"
                cy="65.5"
                rx="4.2"
                ry="2.5"
                fill="#0F766E"
                fillOpacity={isHappy ? "0.18" : "0.09"}
              />
            </>
          )}

          {/* Глаза в зависимости от состояния */}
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
                d="M42.5 61.5C44.3 58.2 48.2 58.2 50 61.5"
                stroke="#0F172A"
                strokeWidth="2.3"
                strokeLinecap="round"
              />
              <path
                d="M70 61.5C71.8 58.2 75.7 58.2 77.5 61.5"
                stroke="#0F172A"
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
                  r="3.4"
                  fill={isCooling ? "#475569" : "#0F172A"}
                />
                <circle cx="47.7" cy="58.2" r="1.05" fill="#FFFFFF" />

                <circle
                  cx="73.5"
                  cy="59.5"
                  r="3.4"
                  fill={isCooling ? "#475569" : "#0F172A"}
                />
                <circle cx="74.7" cy="58.2" r="1.05" fill="#FFFFFF" />
              </g>
              {isCooling && (
                <>
                  <line
                    x1="42.5"
                    y1="56.4"
                    x2="50.5"
                    y2="57.2"
                    stroke="#94A3B8"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                  />
                  <line
                    x1="77.5"
                    y1="56.4"
                    x2="69.5"
                    y2="57.2"
                    stroke="#94A3B8"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                  />
                </>
              )}
            </g>
          )}

          {/* Нос и спокойная мимика */}
          <ellipse
            cx="60"
            cy="64.2"
            rx="2.6"
            ry="1.8"
            fill={isCooling ? "#64748B" : "#0F766E"}
          />
          {isHappy ? (
            <path
              d="M56.2 68.2C57.6 70.3 62.4 70.3 63.8 68.2"
              stroke="#334155"
              strokeWidth="1.9"
              strokeLinecap="round"
            />
          ) : isCooling ? (
            <line
              x1="57.5"
              y1="69"
              x2="62.5"
              y2="69"
              stroke="#64748B"
              strokeWidth="1.7"
              strokeLinecap="round"
            />
          ) : (
            <path
              d="M57.2 68.5C58.4 69.6 61.6 69.6 62.8 68.5"
              stroke="#475569"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
          )}
        </g>
      </svg>
    </Wrapper>
  );
}
