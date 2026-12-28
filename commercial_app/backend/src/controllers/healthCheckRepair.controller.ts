import { ThirdPartyCrossPathBlocked } from "../services/commercialThirdPartyLifecycle.service";
import { Response } from "express";

import { AuthRequest } from "../middlewares/auth.middleware";
import {
  buildHealthRepairPreview,
  executeHealthRepair,
} from "../services/healthCheckRepair.service";

function parseEntityId(value: unknown) {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) {
    throw new Error("Entity ID tidak valid");
  }
  return id;
}

function getStatus(error: unknown) {
  if (error instanceof ThirdPartyCrossPathBlocked) return 409;
  const message = error instanceof Error ? error.message : "";

  if (
    message.includes("tidak ditemukan") ||
    message.includes("belum tersedia") ||
    message.includes("tidak dapat") ||
    message.includes("tidak aman") ||
    message.includes("lebih dari satu") ||
    message.includes("belum berstatus") ||
    message.includes("Data berubah") ||
    message.includes("tidak valid")
  ) {
    return 400;
  }

  return 500;
}

export const previewHealthRepair = async (
  req: AuthRequest,
  res: Response,
) => {
  try {
    const entityId = parseEntityId(req.body?.entity_id);
    const preview = await buildHealthRepairPreview({
      code: req.body?.code,
      entityId,
    });

    res.setHeader("Cache-Control", "no-store");
    return res.json(preview);
  } catch (error) {
    console.error("Health repair preview failed:", error);
    return res.status(getStatus(error)).json({
      message:
        error instanceof Error
          ? error.message
          : "Preview perbaikan gagal dibuat",
    });
  }
};

export const executeHealthRepairController = async (
  req: AuthRequest,
  res: Response,
) => {
  try {
    const entityId = parseEntityId(req.body?.entity_id);
    const fingerprint = String(req.body?.fingerprint || "").trim();

    if (!fingerprint) {
      return res.status(400).json({
        message: "Preview fingerprint wajib disertakan",
      });
    }

    const result = await executeHealthRepair({
      code: req.body?.code,
      entityId,
      expectedFingerprint: fingerprint,
      userId: req.user?.id || null,
    });

    return res.json(result);
  } catch (error) {
    console.error("Health repair execute failed:", error);
    return res.status(getStatus(error)).json({
      message:
        error instanceof Error
          ? error.message
          : "Perbaikan Health Check gagal dijalankan",
    });
  }
};
