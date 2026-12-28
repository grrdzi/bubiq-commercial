import { assertCommercialIsolation } from "./commercialIsolation";
import { PrismaClient } from "@prisma/client";

assertCommercialIsolation();
const prisma = new PrismaClient();

export default prisma;