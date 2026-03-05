const express = require("express");
const mongoose = require("mongoose");
const router = express.Router();
const auth = require("../middleware/auth");
const User = require("../User/User");
const ChatMessage = require("../User/ChatMessage");

const MAX_ATTACHMENT_SIZE_BYTES = 10 * 1024 * 1024;

const resolveParticipants = async (req, res) => {
  const isDoctor = req.user?.role === "doctor";
  const isPatient = req.user?.role === "patient";

  if (!isDoctor && !isPatient) {
    res.status(403).json({ message: "Роль не поддерживается" });
    return null;
  }

  let doctor;
  let patient;

  if (isDoctor) {
    const { patientId } = req.query.patientId ? req.query : req.body;
    if (!patientId || !mongoose.Types.ObjectId.isValid(patientId)) {
      res.status(400).json({ message: "Укажите корректного пациента" });
      return null;
    }

    patient = await User.findOne({
      _id: patientId,
      role: "patient",
      assignedDoctor: req.user.id,
    }).select("name email assignedDoctor");

    if (!patient) {
      res.status(404).json({ message: "Пациент не найден" });
      return null;
    }

    doctor = await User.findById(req.user.id).select("name email");
    if (!doctor) {
      res.status(404).json({ message: "Врач не найден" });
      return null;
    }
  } else {
    patient = await User.findById(req.user.id).select(
      "name email assignedDoctor",
    );

    if (!patient) {
      res.status(404).json({ message: "Пациент не найден" });
      return null;
    }

    if (!patient.assignedDoctor) {
      res.status(400).json({
        message: "К пациенту не привязан врач. Обратитесь в клинику.",
      });
      return null;
    }

    doctor = await User.findById(patient.assignedDoctor).select("name email");
    if (!doctor) {
      res.status(404).json({ message: "Врач не найден" });
      return null;
    }
  }

  return { doctor, patient, isDoctor, isPatient };
};

const mapMessage = (msg) => {
  const messageId = String(msg._id);
  const attachment = msg.attachment?.dataBase64
    ? {
        fileName: msg.attachment.fileName,
        mimeType: msg.attachment.mimeType,
        size: msg.attachment.size,
        downloadUrl: `/api/chat/attachments/${messageId}`,
      }
    : null;

  return {
    id: msg._id,
    senderRole: msg.senderRole,
    senderId: msg.senderId,
    content: msg.content,
    attachment,
    createdAt: msg.createdAt,
    readAt: msg.readAt,
  };
};

const resolveAttachmentPayload = (payloadAttachment) => {
  if (!payloadAttachment) {
    return null;
  }

  const fileName = String(payloadAttachment.fileName || "").trim();
  const mimeType = String(payloadAttachment.mimeType || "").trim();
  const dataBase64 = String(payloadAttachment.dataBase64 || "").trim();
  const size = Number(payloadAttachment.size || 0);

  if (!fileName || !mimeType || !dataBase64 || !size || size < 1) {
    return { error: "Некорректное вложение" };
  }

  if (size > MAX_ATTACHMENT_SIZE_BYTES) {
    return { error: "Файл слишком большой. Максимум 10 МБ" };
  }

  let buffer;
  try {
    buffer = Buffer.from(dataBase64, "base64");
  } catch (error) {
    return { error: "Некорректный формат вложения" };
  }

  if (!buffer.length || buffer.length > MAX_ATTACHMENT_SIZE_BYTES) {
    return { error: "Файл слишком большой. Максимум 10 МБ" };
  }

  const normalizedSize = Math.min(size, buffer.length);

  return {
    fileName,
    mimeType,
    size: normalizedSize,
    dataBase64,
  };
};

router.get("/", auth, async (req, res) => {
  try {
    const context = await resolveParticipants(req, res);
    if (!context) {
      return;
    }

    const { doctor, patient } = context;

    const messages = await ChatMessage.find({
      doctorId: doctor._id,
      patientId: patient._id,
    })
      .sort({ createdAt: 1 })
      .lean();

    res.json({
      doctor: {
        id: doctor._id,
        name: doctor.name,
        email: doctor.email,
      },
      patient: {
        id: patient._id,
        name: patient.name,
        email: patient.email,
      },
      messages: messages.map(mapMessage),
    });
  } catch (error) {
    console.error("Ошибка при получении сообщений:", error);
    res.status(500).json({ message: "Ошибка сервера" });
  }
});

router.post("/", auth, async (req, res) => {
  try {
    const context = await resolveParticipants(req, res);
    if (!context) {
      return;
    }

    const { doctor, patient, isDoctor } = context;
    const { message, attachment } = req.body;
    const messageText = typeof message === "string" ? message.trim() : "";
    const normalizedAttachment = resolveAttachmentPayload(attachment);

    if (normalizedAttachment?.error) {
      return res.status(400).json({ message: normalizedAttachment.error });
    }

    if (!messageText && !normalizedAttachment) {
      return res
        .status(400)
        .json({ message: "Сообщение или вложение обязательно" });
    }

    const chatMessage = new ChatMessage({
      doctorId: doctor._id,
      patientId: patient._id,
      senderId: isDoctor ? doctor._id : patient._id,
      senderRole: isDoctor ? "doctor" : "patient",
      content: messageText,
      attachment: normalizedAttachment || undefined,
    });

    const savedMessage = await chatMessage.save();

    res.status(201).json(mapMessage(savedMessage));
  } catch (error) {
    console.error("Ошибка при отправке сообщения:", error);
    res.status(500).json({ message: "Ошибка сервера" });
  }
});

router.get("/attachments/:messageId", auth, async (req, res) => {
  try {
    const { messageId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(messageId)) {
      return res.status(400).json({ message: "Некорректный идентификатор" });
    }

    const chatMessage = await ChatMessage.findById(messageId).lean();
    if (!chatMessage || !chatMessage.attachment?.dataBase64) {
      return res.status(404).json({ message: "Вложение не найдено" });
    }

    const userId = String(req.user.id);
    const isDoctor =
      req.user.role === "doctor" && String(chatMessage.doctorId) === userId;
    const isPatient =
      req.user.role === "patient" && String(chatMessage.patientId) === userId;
    if (!isDoctor && !isPatient) {
      return res.status(403).json({ message: "Доступ запрещен" });
    }

    const fileBuffer = Buffer.from(chatMessage.attachment.dataBase64, "base64");
    const safeFileName = encodeURIComponent(
      chatMessage.attachment.fileName || "attachment",
    );

    res.setHeader(
      "Content-Type",
      chatMessage.attachment.mimeType || "application/octet-stream",
    );
    res.setHeader(
      "Content-Disposition",
      `attachment; filename*=UTF-8''${safeFileName}`,
    );
    res.setHeader("Content-Length", String(fileBuffer.length));

    return res.send(fileBuffer);
  } catch (error) {
    console.error("Ошибка при скачивании вложения:", error);
    return res.status(500).json({ message: "Ошибка сервера" });
  }
});

module.exports = router;
