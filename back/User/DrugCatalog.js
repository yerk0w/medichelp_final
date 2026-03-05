const mongoose = require("mongoose");

const DrugCatalogSchema = new mongoose.Schema(
  {
    tradeName: {
      type: String,
      required: true,
      trim: true,
    },
    inn: {
      type: String,
      default: "",
      trim: true,
    },
    isTrademark: {
      type: Boolean,
      default: false,
    },
    searchText: {
      type: String,
      required: true,
      index: true,
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: true },
  },
);

DrugCatalogSchema.index({ tradeName: 1, inn: 1 }, { unique: true });

DrugCatalogSchema.pre("validate", function buildSearchText(next) {
  const parts = [this.tradeName || "", this.inn || ""]
    .map((value) => String(value).trim().toLowerCase())
    .filter(Boolean);
  this.searchText = parts.join(" ");
  next();
});

module.exports = mongoose.model("DrugCatalog", DrugCatalogSchema);
