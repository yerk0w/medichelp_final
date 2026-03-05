const fs = require("fs");
const path = require("path");
const dns = require("dns");
const mongoose = require("mongoose");
require("dotenv").config({ path: path.join(__dirname, "..", ".env") });

const DrugCatalog = require("../User/DrugCatalog");

dns.setServers(["8.8.8.8", "1.1.1.1"]);

const parseCsvLine = (line) => {
  const values = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];

    if (char === '"') {
      const next = line[i + 1];
      if (inQuotes && next === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }

    if (char === "," && !inQuotes) {
      values.push(current.trim());
      current = "";
      continue;
    }

    current += char;
  }

  values.push(current.trim());
  return values;
};

const normalizeTrademark = (value) => {
  const normalized = String(value || "").trim().toLowerCase();
  return normalized === "да" || normalized === "yes" || normalized === "true";
};

const run = async () => {
  const csvPath = process.argv[2];
  if (!csvPath) {
    throw new Error("Usage: node scripts/import_drug_catalog.js <path-to-csv>");
  }

  if (!process.env.MONGO_URI) {
    throw new Error("MONGO_URI is not set");
  }

  const raw = fs.readFileSync(csvPath, "utf8");
  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  if (lines.length < 2) {
    throw new Error("CSV has no data rows");
  }

  const header = parseCsvLine(lines[0]).map((column) =>
    column.trim().toLowerCase(),
  );
  const tradeNameIndex = header.findIndex((column) =>
    column.includes("торговое"),
  );
  const innIndex = header.findIndex((column) => column === "мнн");
  const trademarkIndex = header.findIndex((column) =>
    column.includes("торг."),
  );

  if (tradeNameIndex < 0) {
    throw new Error("Failed to detect 'торговое название' column");
  }

  await mongoose.connect(process.env.MONGO_URI);

  const ops = [];
  for (let i = 1; i < lines.length; i += 1) {
    const columns = parseCsvLine(lines[i]);
    const tradeName = String(columns[tradeNameIndex] || "").trim();
    if (!tradeName) {
      continue;
    }

    const inn = innIndex >= 0 ? String(columns[innIndex] || "").trim() : "";
    const isTrademark =
      trademarkIndex >= 0
        ? normalizeTrademark(columns[trademarkIndex])
        : false;
    const searchText = `${tradeName} ${inn}`.trim().toLowerCase();

    ops.push({
      updateOne: {
        filter: { tradeName, inn },
        update: {
          $set: { tradeName, inn, isTrademark, searchText },
        },
        upsert: true,
      },
    });
  }

  if (!ops.length) {
    throw new Error("No valid rows to import");
  }

  const result = await DrugCatalog.bulkWrite(ops, { ordered: false });
  const total = await DrugCatalog.countDocuments();

  console.log(`Processed rows: ${ops.length}`);
  console.log(`Upserted: ${result.upsertedCount}`);
  console.log(`Modified: ${result.modifiedCount}`);
  console.log(`Catalog total: ${total}`);

  await mongoose.disconnect();
};

run().catch(async (error) => {
  console.error(error.message || error);
  try {
    await mongoose.disconnect();
  } catch (_) {
    // ignore disconnect errors
  }
  process.exit(1);
});
