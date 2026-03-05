require("dotenv").config();
const dns = require("dns");
const mongoose = require("mongoose");
const express = require("express");
const cors = require("cors");
const bcrypt = require("bcrypt");
const crypto = require("crypto");
const jwt = require("jsonwebtoken");
const auth = require("./middleware/auth");
const User = require("./User/User");
const VerificationCode = require("./User/VerificationCode");
const {
  generateVerificationCode,
  sendPasswordResetEmail,
  sendDoctorRegistrationPendingEmail,
  sendDoctorApprovedEmail,
  sendDoctorCredentialsEmail,
} = require("./utils/emailService");

const app = express();
const PORT = process.env.PORT || 5001;
const MONGO_URI = process.env.MONGO_URI;
const JWT_SECRET = process.env.JWT_SECRET;
const ADMIN_EMAIL = process.env.ADMIN_EMAIL;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;
const ADMIN_NAME = process.env.ADMIN_NAME || "Administrator";

dns.setServers(["8.8.8.8", "1.1.1.1"]);

if (!MONGO_URI) {
  console.error("ERROR: MONGO_URI is not set in .env");
  process.exit(1);
}
if (!JWT_SECRET) {
  console.error("ERROR: JWT_SECRET is not set in .env");
  process.exit(1);
}

const validateEmail = (email) => {
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return emailRegex.test(email);
};

const validatePassword = (password) => {
  return password && password.length >= 6;
};

const requireAdmin = (req, res, next) => {
  if (req.user?.role !== "admin") {
    return res.status(403).json({ message: "Access denied. Admin only." });
  }
  next();
};

const ensureAdminUser = async () => {
  if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
    console.warn(
      "Admin bootstrap skipped: set ADMIN_EMAIL and ADMIN_PASSWORD in back/.env",
    );
    return;
  }

  const normalizedAdminEmail = ADMIN_EMAIL.toLowerCase().trim();
  const existingAdmin = await User.findOne({ email: normalizedAdminEmail });
  if (existingAdmin) {
    return;
  }

  const salt = await bcrypt.genSalt(10);
  const hashedPassword = await bcrypt.hash(ADMIN_PASSWORD, salt);
  await User.create({
    name: ADMIN_NAME.trim(),
    email: normalizedAdminEmail,
    password: hashedPassword,
    role: "admin",
    approvalStatus: "approved",
  });

  console.log(`Admin user created: ${normalizedAdminEmail}`);
};

mongoose
  .connect(MONGO_URI)
  .then(async () => {
    console.log("MongoDB connected");
    await ensureAdminUser();
  })
  .catch((err) => {
    console.log("MongoDB connection error:", err);
    process.exit(1);
  });

app.use(cors());
app.use(express.json({ limit: "15mb" }));

app.post("/api/register", async (req, res) => {
  return res.status(403).json({
    message: "Регистрация врача отключена. Аккаунт врача создает администратор.",
  });
});

app.post("/api/login", async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ message: "Please fill all fields" });
    }

    const normalizedEmail = email.toLowerCase().trim();
    const user = await User.findOne({ email: normalizedEmail });

    if (!user) {
      return res.status(400).json({ message: "Invalid email or password" });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(400).json({ message: "Invalid email or password" });
    }

    if (user.role === "doctor" && user.approvalStatus !== "approved") {
      return res.status(403).json({
        message:
          "Ваш аккаунт врача еще не подтвержден администратором. После одобрения вы получите письмо на email.",
        approvalStatus: user.approvalStatus,
      });
    }

    const payload = {
      user: {
        id: user.id,
        role: user.role || "patient",
      },
    };

    jwt.sign(payload, JWT_SECRET, { expiresIn: "30d" }, (err, token) => {
      if (err) throw err;

      res.status(200).json({
        token,
        name: user.name,
        email: user.email,
        userId: user._id,
        role: user.role || "patient",
      });
    });
  } catch (error) {
    console.error("Login error:", error);
    res.status(500).json({ message: "Server error" });
  }
});

app.post("/api/forgot-password", async (req, res) => {
  try {
    const { email } = req.body;

    if (!email) {
      return res.status(400).json({ message: "Email is required" });
    }

    const normalizedEmail = email.toLowerCase().trim();
    const user = await User.findOne({ email: normalizedEmail });
    if (!user) {
      return res.json({
        message: "If this email exists, reset instructions were sent",
      });
    }

    const code = generateVerificationCode();
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000);

    await VerificationCode.deleteMany({
      email: normalizedEmail,
      type: "password_reset",
    });

    const verificationCode = new VerificationCode({
      email: normalizedEmail,
      code,
      type: "password_reset",
      expiresAt,
    });

    await verificationCode.save();
    await sendPasswordResetEmail(normalizedEmail, code);

    res.json({
      message: "If this email exists, reset instructions were sent",
    });
  } catch (error) {
    console.error("Forgot password error:", error);
    res.status(500).json({ message: "Server error" });
  }
});

app.post("/api/reset-password", async (req, res) => {
  try {
    const { email, code, newPassword } = req.body;

    if (!email || !code || !newPassword) {
      return res.status(400).json({ message: "All fields are required" });
    }

    if (!validatePassword(newPassword)) {
      return res
        .status(400)
        .json({ message: "Password must contain at least 6 characters" });
    }

    const normalizedEmail = email.toLowerCase().trim();

    const verificationCode = await VerificationCode.findOne({
      email: normalizedEmail,
      code,
      type: "password_reset",
      expiresAt: { $gt: new Date() },
    });

    if (!verificationCode) {
      return res.status(400).json({ message: "Invalid or expired code" });
    }

    const user = await User.findOne({ email: normalizedEmail });
    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }

    const salt = await bcrypt.genSalt(10);
    user.password = await bcrypt.hash(newPassword, salt);
    await user.save();

    await VerificationCode.deleteMany({
      email: normalizedEmail,
      type: "password_reset",
    });

    res.json({ message: "Password changed successfully" });
  } catch (error) {
    console.error("Reset password error:", error);
    res.status(500).json({ message: "Server error" });
  }
});

app.get("/api/admin/doctor-requests", auth, requireAdmin, async (req, res) => {
  try {
    const pendingDoctors = await User.find({
      role: "doctor",
      approvalStatus: "pending",
    })
      .select("name email approvalRequestedAt registeredAt")
      .sort({ approvalRequestedAt: 1, registeredAt: 1 });

    res.json(
      pendingDoctors.map((doctor) => ({
        id: doctor._id,
        name: doctor.name,
        email: doctor.email,
        approvalRequestedAt: doctor.approvalRequestedAt || doctor.registeredAt,
      })),
    );
  } catch (error) {
    console.error("Failed to fetch doctor requests:", error);
    res.status(500).json({ message: "Server error" });
  }
});

app.post(
  "/api/admin/doctor-requests/:doctorId/approve",
  auth,
  requireAdmin,
  async (req, res) => {
    try {
      const { doctorId } = req.params;
      if (!mongoose.Types.ObjectId.isValid(doctorId)) {
        return res.status(400).json({ message: "Invalid doctor id" });
      }

      const doctor = await User.findOne({ _id: doctorId, role: "doctor" });
      if (!doctor) {
        return res.status(404).json({ message: "Doctor not found" });
      }

      doctor.approvalStatus = "approved";
      doctor.approvedAt = new Date();
      doctor.approvedBy = req.user.id;
      doctor.rejectionReason = "";
      await doctor.save();

      try {
        await sendDoctorApprovedEmail(doctor.email, doctor.name);
      } catch (emailError) {
        console.error("Failed to send approval email:", emailError);
      }

      res.json({ message: "Doctor approved successfully" });
    } catch (error) {
      console.error("Failed to approve doctor:", error);
      res.status(500).json({ message: "Server error" });
    }
  },
);

app.post(
  "/api/admin/doctor-requests/:doctorId/reject",
  auth,
  requireAdmin,
  async (req, res) => {
    try {
      const { doctorId } = req.params;
      const reason = String(req.body?.reason || "").trim();
      if (!mongoose.Types.ObjectId.isValid(doctorId)) {
        return res.status(400).json({ message: "Invalid doctor id" });
      }

      const doctor = await User.findOne({ _id: doctorId, role: "doctor" });
      if (!doctor) {
        return res.status(404).json({ message: "Doctor not found" });
      }

      doctor.approvalStatus = "rejected";
      doctor.approvedAt = null;
      doctor.approvedBy = req.user.id;
      doctor.rejectionReason = reason;
      await doctor.save();

      res.json({ message: "Doctor request rejected" });
    } catch (error) {
      console.error("Failed to reject doctor:", error);
      res.status(500).json({ message: "Server error" });
    }
  },
);

app.post("/api/admin/doctors", auth, requireAdmin, async (req, res) => {
  try {
    const { name, email, temporaryPassword } = req.body;

    if (!name || !email) {
      return res.status(400).json({ message: "Name and email are required" });
    }
    if (name.trim().length < 2) {
      return res
        .status(400)
        .json({ message: "Name must contain at least 2 characters" });
    }
    if (!validateEmail(email)) {
      return res.status(400).json({ message: "Invalid email format" });
    }

    const normalizedEmail = email.toLowerCase().trim();
    const existingUser = await User.findOne({ email: normalizedEmail });
    if (existingUser) {
      return res
        .status(400)
        .json({ message: "User with this email already exists" });
    }

    let plainPassword = temporaryPassword;
    if (plainPassword) {
      if (!validatePassword(plainPassword)) {
        return res
          .status(400)
          .json({ message: "Password must contain at least 6 characters" });
      }
    } else {
      plainPassword = crypto.randomBytes(4).toString("hex");
    }

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(plainPassword, salt);
    const doctor = await User.create({
      name: name.trim(),
      email: normalizedEmail,
      password: hashedPassword,
      role: "doctor",
      approvalStatus: "approved",
      approvedAt: new Date(),
      approvedBy: req.user.id,
      approvalRequestedAt: new Date(),
    });

    try {
      await sendDoctorCredentialsEmail(doctor.email, doctor.name, plainPassword);
    } catch (emailError) {
      console.error("Failed to send doctor credentials email:", emailError);
    }

    return res.status(201).json({
      message: "Doctor account created successfully",
      doctorId: doctor._id,
      temporaryPassword: plainPassword,
    });
  } catch (error) {
    console.error("Failed to create doctor account:", error);
    return res.status(500).json({ message: "Server error" });
  }
});

app.use("/api/entries", require("./routes/entries"));
app.use("/api/profile", require("./routes/profile"));
app.use("/api/analytics", require("./routes/analytics"));
app.use("/api/courses", require("./routes/courses"));
app.use("/api/report", require("./routes/report"));
app.use("/api/insight", require("./routes/insight"));
app.use("/api/patients", require("./routes/patients"));
app.use("/api/chat", require("./routes/chat"));
app.use("/api/drugs", require("./routes/drugs"));

const startServer = () =>
  app.listen(PORT, () => console.log(`server run on port ${PORT}`));

if (require.main === module) {
  startServer();
}

module.exports = app;
