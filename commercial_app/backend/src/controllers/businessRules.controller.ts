import type { Request, Response } from "express";
import { getBusinessRulesSnapshot } from "../config/businessRules";

export const getBusinessRules = async (
  _req: Request,
  res: Response,
) => {
  res.setHeader("Cache-Control", "no-store");
  return res.json(getBusinessRulesSnapshot());
};
