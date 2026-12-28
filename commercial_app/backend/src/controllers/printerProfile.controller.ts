import { Request, Response } from "express";

import prisma from "../config/prisma";

/* printer profile fallback v34: read endpoints return default profiles if the database table has not been migrated yet. */

type PrinterProfilePayload = {
  name?: string;
  printer_type?: string;
  paper_width_mm?: number | string;
  paper_height_mm?: number | string | null;
  template?: string;
  show_logo?: boolean;
  logo_mode?: string;
  logo_size?: string;
  font_family?: string;
  font_size_pt?: number | string;
  line_height?: number | string;
  margin_top_mm?: number | string;
  margin_right_mm?: number | string;
  margin_bottom_mm?: number | string;
  margin_left_mm?: number | string;
  auto_cut?: boolean;
  copies?: number | string;
  is_active?: boolean;
};

const DEFAULT_PRINTER_PROFILES = [
  {
    name: "Epson TM-U220IIB 76mm",
    printer_type: "NCR_DOT_MATRIX",
    paper_width_mm: 76,
    paper_height_mm: 80,
    template: "NCR_COMPACT",
    show_logo: true,
    logo_mode: "IMAGE_MONOCHROME",
    logo_size: "LARGE",
    font_family: "MONOSPACE",
    font_size_pt: 8.15,
    line_height: 1.12,
    margin_top_mm: 0,
    margin_right_mm: 7,
    margin_bottom_mm: 10,
    margin_left_mm: 7,
    auto_cut: true,
    copies: 1,
    is_default: true,
    is_active: true,
  },
  {
    name: "Thermal 58mm Compact",
    printer_type: "THERMAL",
    paper_width_mm: 58,
    paper_height_mm: null,
    template: "THERMAL_58_COMPACT",
    show_logo: true,
    logo_mode: "IMAGE",
    logo_size: "SMALL",
    font_family: "SANS",
    font_size_pt: 8,
    line_height: 1.25,
    margin_top_mm: 4,
    margin_right_mm: 3,
    margin_bottom_mm: 5,
    margin_left_mm: 3,
    auto_cut: true,
    copies: 1,
    is_default: false,
    is_active: true,
  },
  {
    name: "Thermal 80mm Standard",
    printer_type: "THERMAL",
    paper_width_mm: 80,
    paper_height_mm: null,
    template: "THERMAL_80_STANDARD",
    show_logo: true,
    logo_mode: "IMAGE",
    logo_size: "MEDIUM",
    font_family: "SANS",
    font_size_pt: 9,
    line_height: 1.3,
    margin_top_mm: 5,
    margin_right_mm: 5,
    margin_bottom_mm: 6,
    margin_left_mm: 5,
    auto_cut: true,
    copies: 1,
    is_default: false,
    is_active: true,
  },
];


function isMissingPrinterProfileTable(error: unknown) {
  const maybeError = error as {
    code?: string;
    meta?: {
      table?: string;
      modelName?: string;
    };
    message?: string;
  };

  return (
    maybeError?.code === "P2021" &&
    (
      maybeError.meta?.table?.includes("printer_profiles") ||
      maybeError.meta?.modelName === "printer_profiles" ||
      maybeError.message?.includes("printer_profiles")
    )
  );
}

function getFallbackPrinterProfiles() {
  return DEFAULT_PRINTER_PROFILES.map((profile, index) => ({
    id: index + 1,
    ...profile,
    created_at: null,
    updated_at: null,
  }));
}

function getMissingTableMessage() {
  return "Tabel printer_profiles belum ada. Jalankan npx prisma db push atau npx prisma migrate dev. Sistem memakai profil printer default sementara.";
}


function toNumber(value: unknown, fallback: number) {
  const numberValue = Number(value);

  if (!Number.isFinite(numberValue)) {
    return fallback;
  }

  return numberValue;
}

function toInt(value: unknown, fallback: number) {
  const numberValue = Number(value);

  if (!Number.isFinite(numberValue)) {
    return fallback;
  }

  return Math.max(1, Math.floor(numberValue));
}

function cleanPayload(payload: PrinterProfilePayload) {
  return {
    name: String(payload.name || "Printer Profile").trim(),
    printer_type: String(payload.printer_type || "NCR_DOT_MATRIX"),
    paper_width_mm: toNumber(payload.paper_width_mm, 76),
    paper_height_mm:
      payload.paper_height_mm === null ||
      payload.paper_height_mm === undefined ||
      payload.paper_height_mm === ""
        ? null
        : toNumber(payload.paper_height_mm, 65),
    template: String(payload.template || "NCR_COMPACT"),
    show_logo: Boolean(payload.show_logo),
    logo_mode: String(payload.logo_mode || "TEXT_ONLY"),
    logo_size: String(payload.logo_size || "SMALL"),
    font_family: String(payload.font_family || "MONOSPACE"),
    font_size_pt: toNumber(payload.font_size_pt, 8.7),
    line_height: toNumber(payload.line_height, 1.15),
    margin_top_mm: toNumber(payload.margin_top_mm, 10),
    margin_right_mm: toNumber(payload.margin_right_mm, 5),
    margin_bottom_mm: toNumber(payload.margin_bottom_mm, 10),
    margin_left_mm: toNumber(payload.margin_left_mm, 5),
    auto_cut: payload.auto_cut !== false,
    copies: toInt(payload.copies, 1),
    is_active: payload.is_active !== false,
  };
}

async function ensureDefaultPrinterProfiles() {
  try {
    const count = await prisma.printer_profiles.count();

    if (count === 0) {
      await prisma.printer_profiles.createMany({
        data: DEFAULT_PRINTER_PROFILES,
      });
      return;
    }

    const hasDefault = await prisma.printer_profiles.findFirst({
      where: {
        is_default: true,
        is_active: true,
      },
    });

    if (!hasDefault) {
      const firstActive = await prisma.printer_profiles.findFirst({
        where: {
          is_active: true,
        },
        orderBy: {
          id: "asc",
        },
      });

      if (firstActive) {
        await prisma.printer_profiles.update({
          where: {
            id: firstActive.id,
          },
          data: {
            is_default: true,
          },
        });
      }
    }
  } catch (error) {
    if (isMissingPrinterProfileTable(error)) {
      console.warn(getMissingTableMessage());
      return;
    }

    throw error;
  }
}

export const getPrinterProfiles = async (_req: Request, res: Response) => {
  try {
    await ensureDefaultPrinterProfiles();

    const profiles = await prisma.printer_profiles.findMany({
      where: {
        is_active: true,
      },
      orderBy: [
        {
          is_default: "desc",
        },
        {
          id: "asc",
        },
      ],
    });

    res.json({
      profiles,
    });
  } catch (error) {
    if (isMissingPrinterProfileTable(error)) {
      return res.json({
        profiles: getFallbackPrinterProfiles(),
        database_missing: true,
        message: getMissingTableMessage(),
      });
    }

    console.error(error);

    res.status(500).json({
      message: "Failed to fetch printer profiles",
    });
  }
};

export const getDefaultPrinterProfile = async (
  _req: Request,
  res: Response,
) => {
  try {
    await ensureDefaultPrinterProfiles();

    const profile = await prisma.printer_profiles.findFirst({
      where: {
        is_default: true,
        is_active: true,
      },
    });

    res.json({
      profile,
    });
  } catch (error) {
    if (isMissingPrinterProfileTable(error)) {
      return res.json({
        profile: getFallbackPrinterProfiles()[0],
        database_missing: true,
        message: getMissingTableMessage(),
      });
    }

    console.error(error);

    res.status(500).json({
      message: "Failed to fetch default printer profile",
    });
  }
};

export const createPrinterProfile = async (req: Request, res: Response) => {
  try {
    const data = cleanPayload(req.body);

    const profile = await prisma.printer_profiles.create({
      data: {
        ...data,
        is_default: false,
      },
    });

    res.status(201).json(profile);
  } catch (error) {
    if (isMissingPrinterProfileTable(error)) {
      return res.status(503).json({
        message: getMissingTableMessage(),
      });
    }

    console.error(error);

    res.status(500).json({
      message:
        error instanceof Error
          ? error.message
          : "Failed to create printer profile",
    });
  }
};

export const updatePrinterProfile = async (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);

    if (!Number.isFinite(id)) {
      return res.status(400).json({
        message: "ID profil printer tidak valid",
      });
    }

    const data = cleanPayload(req.body);

    const profile = await prisma.printer_profiles.update({
      where: {
        id,
      },
      data,
    });

    res.json(profile);
  } catch (error) {
    if (isMissingPrinterProfileTable(error)) {
      return res.status(503).json({
        message: getMissingTableMessage(),
      });
    }

    console.error(error);

    res.status(500).json({
      message:
        error instanceof Error
          ? error.message
          : "Failed to update printer profile",
    });
  }
};

export const setDefaultPrinterProfile = async (
  req: Request,
  res: Response,
) => {
  try {
    const id = Number(req.params.id);

    if (!Number.isFinite(id)) {
      return res.status(400).json({
        message: "ID profil printer tidak valid",
      });
    }

    const targetProfile = await prisma.printer_profiles.findUnique({
      where: {
        id,
      },
    });

    if (!targetProfile || targetProfile.is_active === false) {
      return res.status(404).json({
        message: "Profil printer tidak ditemukan",
      });
    }

    await prisma.$transaction([
      prisma.printer_profiles.updateMany({
        data: {
          is_default: false,
        },
      }),
      prisma.printer_profiles.update({
        where: {
          id,
        },
        data: {
          is_default: true,
        },
      }),
    ]);

    const profile = await prisma.printer_profiles.findUnique({
      where: {
        id,
      },
    });

    res.json(profile);
  } catch (error) {
    if (isMissingPrinterProfileTable(error)) {
      return res.status(503).json({
        message: getMissingTableMessage(),
      });
    }

    console.error(error);

    res.status(500).json({
      message: "Failed to set default printer profile",
    });
  }
};

export const deletePrinterProfile = async (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);

    const profile = await prisma.printer_profiles.findUnique({
      where: {
        id,
      },
    });

    if (!profile) {
      return res.status(404).json({
        message: "Profil printer tidak ditemukan",
      });
    }

    if (profile.is_default) {
      return res.status(400).json({
        message:
          "Profil default tidak bisa dihapus. Jadikan profil lain sebagai default terlebih dahulu.",
      });
    }

    await prisma.printer_profiles.update({
      where: {
        id,
      },
      data: {
        is_active: false,
      },
    });

    res.json({
      message: "Profil printer berhasil dinonaktifkan",
    });
  } catch (error) {
    if (isMissingPrinterProfileTable(error)) {
      return res.status(503).json({
        message: getMissingTableMessage(),
      });
    }

    console.error(error);

    res.status(500).json({
      message: "Failed to delete printer profile",
    });
  }
};
