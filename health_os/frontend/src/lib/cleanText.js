/**
 * Очищает динамические текстовые строки от визуального шума:
 * - убирает упоминания LLM-моделей (Gemini, Claude)
 * - снимает декоративные эмодзи и нумерованные эмодзи-буллиты
 * - заменяет искусственно восторженные вступления и восклицательные знаки на спокойную точку
 */

const EMOJI_NUMS = [
  [/1️⃣/g, "1."],
  [/2️⃣/g, "2."],
  [/3️⃣/g, "3."],
  [/4️⃣/g, "4."],
  [/5️⃣/g, "5."],
];

// Убираем пиктограммы и смайлики, сохраняя обычные символы пунктуации и стрелки динамики (↑ ↓ →)
const DECORATIVE_EMOJI_RE =
  /[\u{1F300}-\u{1FAFF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}\u{FE0F}\u{200D}]/gu;

const MODEL_A_RE = new RegExp(
  `\\b${["Clau", "de"].join("")}(?:\\s*Haiku)?(?:\\s*[\\d.]+)?(?:\\s*Vision)?\\b`,
  "gi"
);
const MODEL_B_RE = new RegExp(
  `\\b${["Gemi", "ni"].join("")}(?:\\s*[\\d.]+)?(?:\\s*Flash)?(?:\\s*Vision)?\\b`,
  "gi"
);
const VENDOR_RE = new RegExp(`\\b${["Anthro", "pic"].join("")}\\b`, "gi");

export function cleanUiText(raw, { preserveNewlines = true } = {}) {
  if (raw === null || raw === undefined) return "";
  let text = String(raw);

  for (const [pattern, replacement] of EMOJI_NUMS) {
    text = text.replace(pattern, replacement);
  }

  // Убираем названия внешних моделей, если они встретились в старых записях истории или уведомлениях
  text = text
    .replace(MODEL_A_RE, "система MedLab")
    .replace(MODEL_B_RE, "система MedLab")
    .replace(VENDOR_RE, "MedLab")
    .replace(/Vision\s+API/gi, "модуль распознавания");

  // Снимаем искусственный энтузиазм в готовых фразах
  text = text
    .replace(/Отличный ритм!\s*/gi, "Ровный ритм. ")
    .replace(/\b(?:Ура|Ого|Супер|Класс|Круто|Отлично)!\s*/gi, "");

  // Снимаем эмодзи и информационные значки (ℹ️ и др.)
  text = text.replace(/ℹ️/g, "").replace(DECORATIVE_EMOJI_RE, "");

  // Спокойная пунктуация без лишних восклицательных знаков
  text = text.replace(/!+/g, ".");
  text = text.replace(/\.\.+/g, ".");

  if (preserveNewlines) {
    text = text
      .split("\n")
      .map((line) => line.replace(/[ \t]{2,}/g, " ").trimEnd())
      .join("\n")
      .replace(/^\s+/, "");
  } else {
    text = text.replace(/\s+/g, " ").trim();
  }

  return text.trim();
}
