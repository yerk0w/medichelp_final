const express = require("express");
const router = express.Router();
const auth = require("../middleware/auth");
const HealthEntry = require("../User/HealthEntry");
const {
  hasAiClient,
  generateTextWithFallback,
} = require("../utils/aiClient");

const fallbackInsights = (entries) => {
  const withHeadache = entries.filter(
    (entry) => typeof entry.headacheLevel === "number",
  );
  const avgHeadache = withHeadache.length
    ? (
        withHeadache.reduce((sum, entry) => sum + entry.headacheLevel, 0) /
        withHeadache.length
      ).toFixed(1)
    : null;

  const commonSymptoms = new Map();
  entries.forEach((entry) => {
    (entry.symptomTags || []).forEach((tag) => {
      if (typeof tag !== "string" || !tag.trim()) return;
      const key = tag.trim().toLowerCase();
      commonSymptoms.set(key, (commonSymptoms.get(key) || 0) + 1);
    });
  });

  const topSymptoms = Array.from(commonSymptoms.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2)
    .map(([tag]) => tag);

  const lines = [];
  if (avgHeadache !== null) {
    lines.push(`• Средний уровень головной боли за период: ${avgHeadache} из 10.`);
  }
  if (topSymptoms.length) {
    lines.push(`• Наиболее частые симптомы: ${topSymptoms.join(", ")}.`);
  }
  lines.push("• Ведите записи ежедневно, чтобы получать более точные выводы.");
  lines.push("• Обсудите изменения симптомов и образа жизни с лечащим врачом.");

  return lines.join("\n");
};

router.get("/", auth, async (req, res) => {
  try {
    const entries = await HealthEntry.find({ userId: req.user.id }).sort({
      entryDate: 1,
    });

    if (entries.length < 3) {
      return res.status(200).json({
        insights:
          "Недостаточно данных для анализа. Пожалуйста, добавьте хотя бы 3 записи о своем самочувствии.",
      });
    }

    const dataForAI = entries.map((entry) => ({
      date: entry.entryDate,
      headache: entry.headacheLevel,
      meds: entry.medications?.filter((m) => m.taken).map((m) => m.name) || [],
      symptoms: entry.symptomTags || [],
      lifestyle: entry.lifestyleTags || [],
      notes: entry.notes,
    }));

    const prompt = `
Ты — "MedicHelp", ИИ-ассистент в медицинском приложении.
Твоя задача — проанализировать JSON-данные о здоровье пользователя и найти 3-4 ключевые корреляции или вывода.

Вот данные пользователя:
${JSON.stringify(dataForAI)}

Найди интересные связи, например:
- "Лекарство -> Симптом" (например, "Прием Ибупрофена снижает головную боль...")
- "Образ жизни -> Симптом" (например, "Плохой сон коррелирует с усталостью...")
- "Триггеры" (например, "Кофе после 16:00 связан с головной болью...")

Твой ответ должен быть на русском языке.
Ответь только списком из 3-4 пунктов. Не пиши вступлений типа "Вот ваш анализ".
Начинай каждый пункт со знака '• '.
`;

    if (!hasAiClient()) {
      return res.status(200).json({
        insights: fallbackInsights(entries),
      });
    }

    try {
      const aiResponse = await generateTextWithFallback(prompt);
      return res.status(200).json({ insights: aiResponse.text });
    } catch (aiError) {
      if (aiError?.code !== "ALL_AI_KEYS_COOLDOWN") {
        console.error("AI generation error in /api/analytics:", aiError);
      }
      return res.status(200).json({
        insights: fallbackInsights(entries),
      });
    }
  } catch (err) {
    console.error(err.message);
    res.status(500).send("Ошибка сервера при генерации аналитики");
  }
});

module.exports = router;
