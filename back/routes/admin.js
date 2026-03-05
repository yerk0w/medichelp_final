const express = require("express");
const mongoose = require("mongoose");
const auth = require("../middleware/auth");
const User = require("../User/User");
const { sendDoctorApprovedEmail } = require("../utils/emailService");

const router = express.Router();

const requireAdmin = (req, res, next) => {
  if (req.user?.role !== "admin") {
    return res.status(403).json({ message: "Access denied. Admin only." });
  }
  next();
};

router.get("/doctor-requests", auth, requireAdmin, async (req, res) => {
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

router.post(
  "/doctor-requests/:doctorId/approve",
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

router.post(
  "/doctor-requests/:doctorId/reject",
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

module.exports = router;
