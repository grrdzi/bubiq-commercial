import {
  HashRouter,
  Routes,
  Route,
  Navigate,
  useLocation,
} from "react-router-dom";

import { useEffect, useState, type ReactNode } from "react";
import axios from "axios";

import LoginPage from './pages/LoginPage';
import DashboardPage from './pages/DashboardPage';
import POSPage from './pages/POSPage';
import MainLayout from './layouts/MainLayout';
import FocusPreviewPage from './commercialFocus/FocusPreviewPage';
import StockPolicyPage from './pages/StockPolicyPage';
import ProductPage from './pages/ProductPage';
import ProductClassificationPage from "./pages/ProductClassificationPage";
import SalesPage from "./pages/SalesPage";
import SupplierPage from "./pages/SupplierPage";
import SupplierDebtPage from "./pages/SupplierDebtPage";
import CustomerDebtPage from "./pages/CustomerDebtPage";
import CustomerPage from "./pages/CustomerPage";
import ReturnPage from "./pages/ReturnPage";
import StockMovementPage from "./pages/StockMovementPage";
import ReportPage from "./pages/ReportPage";
import PeriodicSalesPage from './pages/PeriodicSalesPage';
import UserPage from "./pages/UserPage";
import SettingPage from "./pages/SettingPage";
import PurchasePage from "./pages/PurchasePage";
import PurchaseListPage from "./pages/PurchaseListPage";
import PurchaseDetailPage from "./pages/PurchaseDetailPage";
import CashPage from "./pages/CashPage";
import CashReviewPage from "./pages/CashReviewPage";
import SaleDetailPage from "./pages/SaleDetailPage";
import ActivityLogPage from "./pages/ActivityLogPage";
import StockAdjustmentPage from "./pages/StockAdjustmentPage";
import SupplierReturnCreatePage from "./pages/SupplierReturnCreatePage";
import SupplierReturnListPage from "./pages/SupplierReturnListPage";
import SupplierReturnDetailPage from "./pages/SupplierReturnDetailPage";
import ExchangePage from "./pages/ExchangePage";
import LegacyExchangePage from "./pages/LegacyExchangePage";
import LegacyQuarantinePage from "./pages/LegacyQuarantinePage";
import CustomerDetailPage from "./pages/CustomerDetailPage";
import AIRecommendationPage from "./pages/AIRecommendationPage";
import ReturnExchangePage from './pages/ReturnExchangePage';
import FinancePage from './pages/FinancePage';
import SetupOwnerPage from "./pages/SetupOwnerPage";
import HealthCheckPage from "./pages/HealthCheckPage";
import OwnerDailyBriefPage from "./pages/OwnerDailyBriefPage";
import QuarantinePage from "./pages/QuarantinePage";
import PayrollPage from "./pages/PayrollPage";

import { useAuthStore } from './store/authStore';

const API_URL = "http://127.0.0.1:3131/api";

type SetupStatus = {
  needs_setup: boolean;
  has_owner: boolean;
};

function SetupGate({ children }: { children: ReactNode }) {
  const location = useLocation();
  const [checkingSetup, setCheckingSetup] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [setupError, setSetupError] = useState("");

  const [retryVersion, setRetryVersion] = useState(0);
  const [attemptCount, setAttemptCount] = useState(0);

  useEffect(() => {
    let active = true;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let controller: AbortController | null = null;
    let failures = 0;

    const checkSetupStatus = async () => {
      if (!active) return;
      controller = new AbortController();
      try {
        const response = await axios.get<SetupStatus>(
          `${API_URL}/auth/setup-status`,
          { timeout: 5000, signal: controller.signal },
        );
        if (!active) return;
        setNeedsSetup(response.data.needs_setup);
        setSetupError("");
        setCheckingSetup(false);
        setAttemptCount(0);
      } catch (error) {
        if (!active) return;
        console.warn("Bubiq backend belum siap:", error);
        failures += 1;
        setAttemptCount(failures);
        if (failures >= 3) {
          setCheckingSetup(false);
          setSetupError(
            "Backend atau database belum siap. Bubiq sedang mencoba menghubungkan ulang secara otomatis.",
          );
        }
        retryTimer = window.setTimeout(checkSetupStatus, Math.min(failures * 1500, 5000));
      }
    };

    void checkSetupStatus();
    return () => {
      active = false;
      if (retryTimer !== undefined) window.clearTimeout(retryTimer);
      controller?.abort();
    };
  }, [retryVersion]);

  if (checkingSetup) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#070a12] px-6 text-center text-white">
        <div>
          <p className="text-sm font-bold text-violet-300">
            Bubiq sedang memeriksa setup...
          </p>
          <p className="mt-2 text-sm font-semibold text-slate-400">
            {attemptCount > 0 ? `Mencoba menghubungkan database (percobaan ${attemptCount + 1})...` : "Mohon tunggu sebentar."}
          </p>
        </div>
      </main>
    );
  }

  if (setupError) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#070a12] px-6 text-center text-white">
        <div className="max-w-md rounded-3xl border border-white/10 bg-white/[0.06] p-6">
          <p className="text-lg font-black text-white">Backend belum terhubung</p>
          <p className="mt-3 text-sm font-semibold leading-6 text-slate-300">
            {setupError}
          </p>
          <button
            type="button"
            className="mt-4 cursor-pointer rounded-xl border border-cyan-400/30 px-4 py-2 text-sm font-bold text-cyan-200 hover:bg-cyan-400/10"
            onClick={() => {
              setCheckingSetup(true);
              setSetupError("");
              setAttemptCount(0);
              setRetryVersion((version) => version + 1);
            }}
          >
            Coba Sekarang
          </button>
        </div>
      </main>
    );
  }

  if (needsSetup && location.pathname !== "/setup-owner") {
    return <Navigate to="/setup-owner" replace />;
  }

  return children;
}

function RouteAccessToast() {
  const [toast, setToast] = useState<{
    id: number;
    message: string;
  } | null>(null);

  useEffect(() => {
    const handleRouteWarning = (event: Event) => {
      const customEvent = event as CustomEvent<{
        message?: string;
      }>;

      setToast({
        id: Date.now(),
        message:
          customEvent.detail?.message ||
          "Akses ditolak. Halaman ini hanya dapat dibuka oleh OWNER.",
      });
    };

    window.addEventListener("bubiq-route-warning", handleRouteWarning);

    return () => {
      window.removeEventListener("bubiq-route-warning", handleRouteWarning);
    };
  }, []);

  useEffect(() => {
    if (!toast) return;

    const timer = window.setTimeout(() => {
      setToast(null);
    }, 3200);

    return () => window.clearTimeout(timer);
  }, [toast]);

  if (!toast) return null;

  return (
    <div
      key={toast.id}
      className="pointer-events-none fixed right-4 top-4 z-[99999] max-w-[360px] rounded-2xl border border-amber-300/25 bg-[#120f08]/95 px-4 py-3 text-sm font-bold text-amber-100 shadow-[0_18px_45px_rgba(0,0,0,0.35)] backdrop-blur"
      role="alert"
    >
      <p className="text-[10px] font-black uppercase tracking-[0.16em] text-amber-300">
        Akses dibatasi
      </p>
      <p className="mt-1 leading-5">{toast.message}</p>
    </div>
  );
}


function SessionInactiveToast() {
  const [toast, setToast] = useState<{
    id: number;
    message: string;
  } | null>(null);

  useEffect(() => {
    const handleSessionInactive = (event: Event) => {
      const customEvent = event as CustomEvent<{
        message?: string;
      }>;

      setToast({
        id: Date.now(),
        message:
          customEvent.detail?.message ||
          "Sesi login sudah berakhir. Silakan login ulang.",
      });
    };

    window.addEventListener("bubiq-session-inactive", handleSessionInactive);

    return () => {
      window.removeEventListener("bubiq-session-inactive", handleSessionInactive);
    };
  }, []);

  useEffect(() => {
    if (!toast) return;

    const timer = window.setTimeout(() => {
      setToast(null);
    }, 3800);

    return () => window.clearTimeout(timer);
  }, [toast]);

  if (!toast) return null;

  return (
    <div
      key={toast.id}
      className="pointer-events-none fixed right-4 top-4 z-[99999] max-w-[360px] rounded-2xl border border-violet-300/25 bg-[#120f1d]/95 px-4 py-3 text-sm font-bold text-violet-50 shadow-[0_18px_45px_rgba(0,0,0,0.35)] backdrop-blur"
      role="status"
    >
      <p className="text-[10px] font-black uppercase tracking-[0.16em] text-violet-300">
        Session inactive
      </p>
      <p className="mt-1 leading-5">{toast.message}</p>
    </div>
  );
}


function ProtectedRoute({
  children,
}: {
  children: React.ReactNode;
}) {
  const token = useAuthStore((state) => state.token);

  if (!token) {
    return <Navigate to="/login" replace />;
  }

  return children;
}

function RoleRoute({
  children,
  allowedRoles,
  redirectTo = "/pos",
  message = "Akses ditolak. Halaman ini hanya dapat dibuka oleh OWNER.",
}: {
  children: React.ReactNode;
  allowedRoles: Array<"OWNER" | "STAFF">;
  redirectTo?: string;
  message?: string;
}) {
  const location = useLocation();
  const user = useAuthStore((state) => state.user);
  const denied = !user || !allowedRoles.includes(user.role);

  useEffect(() => {
    if (!denied) return;

    window.dispatchEvent(
      new CustomEvent("bubiq-route-warning", {
        detail: {
          message,
        },
      }),
    );
  }, [denied, location.pathname, message]);

  if (denied) {
    return <Navigate to={redirectTo} replace />;
  }

  return children;
}

export default function App() {
  return (
    <HashRouter>
      <RouteAccessToast />
      <SessionInactiveToast />
      <Routes>
        {/* Read-only UI showroom. Existing operational layout and every route remain unchanged. */}
        <Route
          path="/__commercial-focus-preview"
          element={
            <SetupGate>
              <ProtectedRoute>
                <FocusPreviewPage />
              </ProtectedRoute>
            </SetupGate>
          }
        />
        <Route path="/setup-owner" element={<SetupOwnerPage />} />

        <Route
          path="/login"
          element={
            <SetupGate>
              <LoginPage />
            </SetupGate>
          }
        />

        <Route
          path="/"
          element={
            <SetupGate>
              <ProtectedRoute>
                <MainLayout />
              </ProtectedRoute>
            </SetupGate>
          }
        >
          <Route
            index
            element={
              <RoleRoute allowedRoles={["OWNER"]}>
                <DashboardPage />
              </RoleRoute>
            }
          />


          <Route
            path="owner-daily-brief"
            element={
              <RoleRoute allowedRoles={["OWNER"]}>
                <OwnerDailyBriefPage />
              </RoleRoute>
            }
          />

          <Route
            path="periodic-sales"
            element={<RoleRoute allowedRoles={["OWNER"]}><PeriodicSalesPage /></RoleRoute>}
          />

          <Route
            path="stock-adjustment"
            element={
              <RoleRoute allowedRoles={["OWNER"]}>
                <StockAdjustmentPage />
              </RoleRoute>
            }
          />

          <Route
            path="products"
            element={
              <RoleRoute allowedRoles={["OWNER", "STAFF"]}>
                <ProductPage />
              </RoleRoute>
            }
          />

          <Route path="stock-policies" element={<RoleRoute allowedRoles={["OWNER"]}><StockPolicyPage /></RoleRoute>} />

          <Route
            path="product-classifications"
            element={
              <RoleRoute allowedRoles={["OWNER"]}>
                <ProductClassificationPage />
              </RoleRoute>
            }
          />

          <Route
            path="suppliers"
            element={
              <RoleRoute allowedRoles={["OWNER"]}>
                <SupplierPage />
              </RoleRoute>
            }
          />

          <Route
            path="supplier-debts"
            element={
              <RoleRoute allowedRoles={["OWNER"]}>
                <SupplierDebtPage />
              </RoleRoute>
            }
          />

          <Route
            path="/ai-recommendations"
            element={
              <RoleRoute allowedRoles={["OWNER"]}>
                <AIRecommendationPage />
              </RoleRoute>
            }
          />

          <Route
            path="purchases/:id/edit"
            element={
              <RoleRoute allowedRoles={["OWNER"]}>
                <PurchasePage />
              </RoleRoute>
            }
          />

          <Route
            path="customer-debts"
            element={
              <RoleRoute allowedRoles={["OWNER"]}>
                <CustomerDebtPage />
              </RoleRoute>
            }
          />

          <Route
            path="/sales/:saleId/return"
            element={
              <RoleRoute allowedRoles={["OWNER"]}>
                <ReturnPage />
              </RoleRoute>
            }
          />

          <Route
            path="/returnexchangehistory"
            element={
              <RoleRoute allowedRoles={["OWNER"]}>
                <ReturnExchangePage />
              </RoleRoute>
            }
          />

          <Route
            path="quarantine"
            element={
              <RoleRoute allowedRoles={["OWNER"]}>
                <QuarantinePage />
              </RoleRoute>
            }
          />

          <Route
            path="stock-movements"
            element={
              <RoleRoute allowedRoles={["OWNER"]}>
                <StockMovementPage />
              </RoleRoute>
            }
          />

          <Route
            path="reports"
            element={
              <RoleRoute allowedRoles={["OWNER"]}>
                <ReportPage />
              </RoleRoute>
            }
          />

          <Route
            path="activity-logs"
            element={
              <RoleRoute allowedRoles={["OWNER"]}>
                <ActivityLogPage />
              </RoleRoute>
            }
          />

          <Route
            path="health-check"
            element={
              <RoleRoute allowedRoles={["OWNER"]}>
                <HealthCheckPage />
              </RoleRoute>
            }
          />

          <Route
            path="settings"
            element={
              <RoleRoute allowedRoles={["OWNER"]}>
                <SettingPage />
              </RoleRoute>
            }
          />

          <Route
            path="users"
            element={
              <RoleRoute allowedRoles={["OWNER"]}>
                <UserPage />
              </RoleRoute>
            }
          />

          <Route
            path="purchase"
            element={
              <RoleRoute allowedRoles={["OWNER"]}>
                <PurchasePage />
              </RoleRoute>
            }
          />

          <Route
            path="purchases"
            element={
              <RoleRoute allowedRoles={["OWNER"]}>
                <PurchaseListPage />
              </RoleRoute>
            }
          />

          <Route 
            path="/sales/:saleId/exchange"
            element={
            <RoleRoute allowedRoles={["OWNER"]}>
              <ExchangePage />
            </RoleRoute>
            }
          />

          <Route
            path="/exchanges/legacy"
            element={
              <RoleRoute allowedRoles={["OWNER"]}>
                <LegacyExchangePage />
              </RoleRoute>
            }
          />

          <Route
            path="/exchanges/legacy/quarantine"
            element={
              <RoleRoute allowedRoles={["OWNER"]}>
                <LegacyQuarantinePage />
              </RoleRoute>
            }
          />

          <Route
            path="supplier-returns/create"
            element={
              <RoleRoute allowedRoles={["OWNER"]}>
                <SupplierReturnCreatePage />
              </RoleRoute>
            }
          />

          <Route
            path="supplier-returns"
            element={
              <RoleRoute allowedRoles={["OWNER"]}>
                <SupplierReturnListPage />
              </RoleRoute>
            }
          />

          <Route
            path="supplier-returns/:id"
            element={
              <RoleRoute allowedRoles={["OWNER"]}>
                <SupplierReturnDetailPage />
              </RoleRoute>
            }
          />

          <Route
            path="purchases/:id"
            element={
              <RoleRoute allowedRoles={["OWNER"]}>
                <PurchaseDetailPage />
              </RoleRoute>
            }
          />

          <Route
            path="cash/review"
            element={<RoleRoute allowedRoles={["OWNER"]}><CashReviewPage /></RoleRoute>}
          />

          <Route
            path="cash"
            element={
              <RoleRoute allowedRoles={["OWNER"]}>
                <CashPage />
              </RoleRoute>
            }
          />

          <Route
            path="payroll"
            element={
              <RoleRoute allowedRoles={["OWNER"]}>
                <PayrollPage />
              </RoleRoute>
            }
          />

          <Route 
            path="/customers/:id" 
            element={
              <RoleRoute allowedRoles={["OWNER"]}>
                <CustomerDetailPage />
              </RoleRoute>
            } 
          />

          <Route
            path="stock-adjustments"
            element={
              <RoleRoute allowedRoles={["OWNER"]}>
                <StockAdjustmentPage />
              </RoleRoute>
            }
          />

          <Route
            path="finance"
            element={
              <RoleRoute allowedRoles={["OWNER"]}>
                <FinancePage />
              </RoleRoute>
            }
          />
          <Route
            path="pos"
            element={
              <RoleRoute allowedRoles={["OWNER", "STAFF"]}>
                <POSPage />
              </RoleRoute>
            }
          />

          <Route
            path="sales"
            element={
              <RoleRoute allowedRoles={["OWNER", "STAFF"]}>
                <SalesPage />
              </RoleRoute>
            }
          />

          <Route
            path="sales/:id"
            element={
              <RoleRoute allowedRoles={["OWNER", "STAFF"]}>
                <SaleDetailPage />
              </RoleRoute>
            }
          />

          <Route
            path="customers"
            element={
              <RoleRoute allowedRoles={["OWNER", "STAFF"]}>
                <CustomerPage />
              </RoleRoute>
            }
          />

          <Route path="*" element={<Navigate to="/pos" replace />} />
        </Route>
      </Routes>
    </HashRouter>
  );
}