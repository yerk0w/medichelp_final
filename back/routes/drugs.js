const express = require("express");
const auth = require("../middleware/auth");
const DrugCatalog = require("../User/DrugCatalog");

const router = express.Router();

const escapeRegex = (value) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

router.get("/search", auth, async (req, res) => {
  try {
    const queryRaw = String(req.query.query || "").trim();
    const limitRaw = Number(req.query.limit || 20);
    const limit = Math.min(Math.max(limitRaw, 1), 50);

    if (!queryRaw) {
      return res.json({ items: [] });
    }

    const terms = queryRaw
      .toLowerCase()
      .split(/\s+/)
      .map((term) => term.trim())
      .filter(Boolean)
      .slice(0, 5);

    const andConditions = terms.map((term) => {
      const regex = { $regex: escapeRegex(term), $options: "i" };
      return {
        $or: [{ tradeName: regex }, { inn: regex }, { searchText: regex }],
      };
    });

    const items = await DrugCatalog.find(
      { $and: andConditions },
      { tradeName: 1, inn: 1, isTrademark: 1 },
    )
      .sort({ tradeName: 1 })
      .limit(limit)
      .lean();

    return res.json({
      items: items.map((item) => ({
        id: String(item._id),
        tradeName: item.tradeName,
        inn: item.inn || "",
        isTrademark: Boolean(item.isTrademark),
      })),
    });
  } catch (error) {
    console.error("Drug search error:", error);
    return res.status(500).json({ message: "Ошибка сервера" });
  }
});

module.exports = router;
