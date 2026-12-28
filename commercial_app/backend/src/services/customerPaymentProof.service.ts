import type {} from "multer";
import fs from "fs";
import path from "path";

function sanitizePaymentProofFileSegment(
  value: unknown,
  fallback = "NA",
) {
  const cleaned = String(value || "")
    .trim()
    .replace(/[\\/:*?"<>|]+/g, "-")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");

  return cleaned || fallback;
}

function formatPaymentProofDateForFile(value: unknown) {
  const date = value ? new Date(String(value)) : new Date();

  if (Number.isNaN(date.getTime())) {
    return "tanpa-tanggal";
  }

  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function getPaymentProofImageExtension(file: Express.Multer.File) {
  const originalExtension = path
    .extname(file.originalname || "")
    .toLowerCase();

  if ([".jpg", ".jpeg", ".png", ".webp"].includes(originalExtension)) {
    return originalExtension === ".jpeg" ? ".jpg" : originalExtension;
  }

  if (file.mimetype === "image/png") return ".png";
  if (file.mimetype === "image/webp") return ".webp";

  return ".jpg";
}

function getUniquePaymentProofFilePath(
  folderPath: string,
  baseName: string,
  extension: string,
) {
  let counter = 0;

  while (true) {
    const suffix = counter === 0 ? "" : `-${counter + 1}`;
    const filePath = path.join(folderPath, `${baseName}${suffix}${extension}`);

    if (!fs.existsSync(filePath)) {
      return filePath;
    }

    counter += 1;
  }
}

export function renameCustomerDebtPaymentProofFile(
  file: Express.Multer.File,
  args: {
    customerName: string;
    invoiceNumber: string;
    invoiceDate: Date | string | null | undefined;
    paymentMethod: string;
    nominalNota: number;
  },
) {
  const folderPath = path.dirname(file.path);
  const extension = getPaymentProofImageExtension(file);

  const baseName = [
    sanitizePaymentProofFileSegment(args.customerName, "Customer"),
    sanitizePaymentProofFileSegment(args.invoiceNumber, "Invoice"),
    sanitizePaymentProofFileSegment(
      formatPaymentProofDateForFile(args.invoiceDate),
      "Tanggal",
    ),
    sanitizePaymentProofFileSegment(args.paymentMethod, "Bayar"),
    sanitizePaymentProofFileSegment(
      Math.round(Number(args.nominalNota || 0)),
      "0",
    ),
  ].join("-");

  const finalPath = getUniquePaymentProofFilePath(
    folderPath,
    baseName,
    extension,
  );

  fs.renameSync(file.path, finalPath);

  file.path = finalPath;
  file.filename = path.basename(finalPath);

  return `/uploads/payment-proofs/${path.basename(finalPath)}`;
}

export function cleanupUploadedPaymentProofFile(
  file?: Express.Multer.File,
) {
  if (!file?.path) return;

  try {
    if (fs.existsSync(file.path)) {
      fs.unlinkSync(file.path);
    }
  } catch {
    // Cleanup failure must not hide the original request error.
  }
}
