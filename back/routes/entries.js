const express = require("express");
const router = express.Router();
const auth = require("../middleware/auth");
const HealthEntry = require("../User/HealthEntry");
const Medication = require("../User/Medication");

const parseTimeWindow = (slot) => {
  const value = String(slot || "").trim();
  const match = value.match(/^(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})$/);
  if (!match) return null;

  const startHour = Number(match[1]);
  const startMinute = Number(match[2]);
  const endHour = Number(match[3]);
  const endMinute = Number(match[4]);

  if (
    startHour > 23 ||
    endHour > 23 ||
    startMinute > 59 ||
    endMinute > 59
  ) {
    return null;
  }

  return {
    startMinutes: startHour * 60 + startMinute,
    endMinutes: endHour * 60 + endMinute,
  };
};

const flattenMedicationPlan = (medications, medicationsTaken) => {
  const takenMedIds = new Set();
  const takenSlots = new Set();

  (medicationsTaken || []).forEach((item) => {
    if (item.status !== "taken" || !item.medId) return;
    const medId = String(item.medId);
    takenMedIds.add(medId);
    if (item.scheduleSlot) {
      takenSlots.add(`${medId}::${String(item.scheduleSlot).trim()}`);
    }
  });

  const now = new Date();
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const items = [];

  medications.forEach((med) => {
    const medId = String(med._id);
    const schedule =
      Array.isArray(med.schedule) && med.schedule.length ? med.schedule : [""];

    schedule.forEach((slot, index) => {
      const slotLabel = String(slot || "").trim();
      const parsedWindow = parseTimeWindow(slotLabel);
      const slotKey = `${medId}::${slotLabel || index}`;

      const locked = parsedWindow ? nowMinutes < parsedWindow.startMinutes : false;
      const taken = takenSlots.has(slotKey)
        ? true
        : takenMedIds.has(medId) && !slotLabel;

      items.push({
        id: `${medId}__${index}`,
        medId,
        scheduleSlot: slotLabel || null,
        name: med.name || "Без названия",
        time: slotLabel,
        taken,
        locked,
      });
    });
  });

  return items;
};

router.get("/", auth, async (req, res) => {
  try {
    const entries = await HealthEntry.find({ userId: req.user.id })
      .sort({ entryDate: -1 })
      .limit(100);

    res.json(entries);
  } catch (err) {
    console.error(err.message);
    res.status(500).send("Ошибка сервера");
  }
});

router.post("/", auth, async (req, res) => {
  try {
    const {
      entryDate,
      courseId,
      medications,
      medicationsTaken,
      symptoms,
      headacheLevel,
      symptomTags,
      lifestyleTags,
      notes,
    } = req.body;

    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const end = new Date();
    end.setHours(23, 59, 59, 999);

    let entry = await HealthEntry.findOne({
      userId: req.user.id,
      entryDate: { $gte: start, $lte: end },
    });

    if (entry) {
      entry.courseId = courseId;
      entry.medications = medications;
      entry.medicationsTaken = medicationsTaken;
      entry.symptoms = symptoms;
      entry.headacheLevel = headacheLevel;
      entry.symptomTags = symptomTags;
      entry.lifestyleTags = lifestyleTags;
      entry.notes = notes;
      entry.entryDate = entryDate || new Date();
    } else {
      entry = new HealthEntry({
        userId: req.user.id,
        entryDate: entryDate || new Date(),
        courseId,
        medications,
        medicationsTaken,
        symptoms,
        headacheLevel,
        symptomTags,
        lifestyleTags,
        notes,
      });
    }

    const savedEntry = await entry.save();
    res.status(201).json(savedEntry);
  } catch (err) {
    console.error(err.message);
    res.status(500).send("Ошибка сервера");
  }
});

router.get("/today", auth, async (req, res) => {
  try {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const end = new Date();
    end.setHours(23, 59, 59, 999);

    const entry = await HealthEntry.findOne({
      userId: req.user.id,
      entryDate: { $gte: start, $lte: end },
    }).sort({ entryDate: -1 });

    if (!entry) {
      return res.json([]);
    }

    if (entry.courseId) {
      const meds = await Medication.find({ courseId: entry.courseId }).lean();
      if (!meds.length) {
        if (Array.isArray(entry.medications) && entry.medications.length > 0) {
          return res.json(entry.medications);
        }
        return res.json([]);
      }

      return res.json(flattenMedicationPlan(meds, entry.medicationsTaken));
    }

    if (Array.isArray(entry.medications) && entry.medications.length > 0) {
      return res.json(entry.medications);
    }

    return res.json([]);
  } catch (err) {
    console.error(err.message);
    res.status(500).send("Ошибка сервера");
  }
});

module.exports = router;
