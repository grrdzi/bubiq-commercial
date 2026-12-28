// M1B HARD LOCK (server): Commercial cannot run until clean database and markup-free core are verified.
throw new Error('BUBIQ_M1B_RUNTIME_LOCKED: server entrypoint disabled.');

import express from 'express';
import cors from 'cors';

// Preserve the existing isolation guard without querying business data on the root route.
import './config/prisma';
import { getJwtSecret, getDesktopLaunchKey, desktopIdentityProof } from './config/jwtSecret';
import { startAutomaticBackupScheduler } from './services/backupScheduler.service';
import { getUploadsRoot, mountPublicUploadRoutes } from './services/uploadRoots.service';
import paymentProofRoutes from './routes/paymentProof.routes';

import productRoutes from './routes/product.routes';
import dashboardRoutes from './routes/dashboard.routes';
import saleRoutes from './routes/sale.routes';
import stockRoutes from './routes/stock.routes';
import supplierRoutes from './routes/supplier.routes';
import purchaseRoutes from './routes/purchase.routes';
import customerRoutes from './routes/customer.routes';
import authRoutes from './routes/auth.routes';
import returnRoutes from './routes/return.routes';
import userRoutes from './routes/user.routes';
import cashRoutes from './routes/cash.routes';
import backupRoutes from './routes/backup.routes';
import activityLogRoutes from './routes/activityLog.routes';
import stockPolicyRoutes from './routes/stockPolicy.routes';
import notificationRoutes from './routes/notification.routes';
import stockAdjustmentRoutes from './routes/stockAdjustment.routes';
import supplierReturnRoutes from './routes/supplierReturn.routes';
import reportRoutes from './routes/reports.routes';
import exchangeRoutes from './routes/exchange.routes';
import aiRecommendationRoutes from './routes/aiRecommendation.routes';
import aiBusinessHealthRoutes from './routes/aiBusinessHealth.routes';
import categoryRoutes from './routes/category.routes';
import financeRoutes from './routes/finance.routes';
import printerProfileRoutes from './routes/printerProfile.routes';
import settingRoutes from './routes/setting.routes';
import customerThrRoutes from "./routes/customerThr.routes";
import healthCheckRoutes from "./routes/healthCheck.routes";
import ownerDailyBriefRoutes from "./routes/ownerDailyBrief.routes";
import businessRulesRoutes from "./routes/businessRules.routes";
import productClassificationRoutes from "./routes/productClassification.routes";
import quarantineRoutes from "./routes/quarantine.routes";
import payrollRoutes from "./routes/payroll.routes";

const app = express();

const uploadsRoot = getUploadsRoot();
// Refuse to bind without a valid per-launch key. The endpoint is before CORS;
// it returns only a domain-separated proof, not business data or a secret key.
getDesktopLaunchKey();
app.get('/__commercial/identity', (req, res) => {
  const challenge = req.query.challenge;
  if (typeof challenge !== 'string' || !/^[0-9a-f]{64}$/.test(challenge)) {
    return res.status(400).end();
  }
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return res.type('text/plain').send(desktopIdentityProof(challenge));
});

// Commercial offline renderer only; no arbitrary localhost ports or external origin overrides.
app.use(cors({
  origin(origin, callback) {
    // Requests without Origin are not cross-origin browser requests.
    // Electron file:// renderer usually sends the literal 'null' Origin.
    const allowed = !origin || origin === "null" ||
      origin === "http://127.0.0.1:5174";
    callback(null, allowed);
  },
}));
app.use(express.json());

// M4Z: Only explicitly public assets are served without authentication.
mountPublicUploadRoutes(app);
// Payment proofs are private and require OWNER authentication.
app.use('/api/payment-proofs', paymentProofRoutes);

app.use('/api/products', productRoutes);
app.use('/api/categories', categoryRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/sales', saleRoutes);
app.use('/api/stocks', stockRoutes);
app.use('/api/suppliers', supplierRoutes);
app.use('/api/purchases', purchaseRoutes);
app.use('/api/customers', customerRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/returns', returnRoutes);
app.use('/api/users', userRoutes);
app.use('/api/cash', cashRoutes);
app.use('/api/finance', financeRoutes);
app.use('/api/backups', backupRoutes);
app.use('/api/activity-logs', activityLogRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/stock-policies', stockPolicyRoutes);
app.use('/api/stock-adjustments', stockAdjustmentRoutes);
app.use('/api/supplier-returns', supplierReturnRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/exchanges', exchangeRoutes);
app.use('/api/ai-recommendations', aiRecommendationRoutes);
app.use('/api/ai/business-health', aiBusinessHealthRoutes);
app.use('/api/printer-profiles', printerProfileRoutes);
app.use('/api/settings', settingRoutes);
app.use("/api/customer-thr", customerThrRoutes);
app.use("/api/health-check", healthCheckRoutes);
app.use("/api/owner-daily-brief", ownerDailyBriefRoutes);
app.use("/api/business-rules", businessRulesRoutes);
app.use("/api/product-classifications", productClassificationRoutes);
app.use("/api/quarantine", quarantineRoutes);
app.use("/api/payroll", payrollRoutes);

// The mounted category router is the only category API; it requires authMiddleware.
// Public root is liveness only. Authenticated readiness/repair remains /api/health-check.
app.get('/', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({ status: 'ok' });
});

// Reject missing/insecure secret before opening a network listener.
getJwtSecret();

const PORT = Number(process.env.PORT || 3000);
const HOST = String(process.env.BUBIQ_API_HOST || "127.0.0.1").trim();

app.listen(PORT, HOST, () => {
  console.log(`Server running at ${HOST}:${PORT}`);
  console.log(`Uploads served from: ${uploadsRoot}`);
  startAutomaticBackupScheduler();
});
