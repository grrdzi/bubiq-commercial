import { Request, Response } from "express";

import { buildOwnerDailyBrief } from "../services/ownerDailyBrief.service";

export const getOwnerDailyBrief = async (
  _req: Request,
  res: Response,
) => {
  try {
    const brief = await buildOwnerDailyBrief();

    res.setHeader("Cache-Control", "no-store");
    return res.json(brief);
  } catch (error) {
    console.error("Failed to build Owner Daily Brief:", error);

    return res.status(500).json({
      message:
        error instanceof Error
          ? error.message
          : "Gagal membuat Owner Daily Brief",
    });
  }
};
