import "./studio-final.css";
import LiveSettingsShell from "../components/LiveSettingsShell";
import "../components/live-money.css";
import { useCallback, useEffect, useMemo, useState } from "react";
import axios from "axios";
import {
  Banknote,
  CalendarCheck,
  CircleDollarSign,
  CreditCard,
  ListChecks,
  RefreshCw,
  Save,
  Users,
  Utensils,
  WalletCards,
  X,
} from "lucide-react";

import api from "../api/api";
import SearchableSelect, {
  type SearchableSelectOption,
} from "../components/ui/SearchableSelect";
import { useToast } from "../components/ui/toast-context";
import { useConfirm } from "../components/ui/confirm-context";
import "./payroll-focus.css";

type Attendance = {
  id: number;
  work_date: string;
  attendance_status: string;
  meal_entitlement: string;
  meal_amount: number | string;
  notes?: string | null;
};

type MealPayout = {
  id: number;
  payout_date: string;
  amount: number | string;
  source_type: string;
  notes?: string | null;
};

type AdvanceRow = {
  id: number;
  transaction_date: string;
  transaction_type: string;
  direction: string;
  amount: number | string;
  source_type: string;
  notes?: string | null;
};

type PayrollPaymentSplit = {
  id: number;
  source_type: string;
  amount: number | string;
  payment_date: string;
};

type PayrollRow = {
  id: number;
  status: string;
  base_salary_snapshot: number | string;
  present_days: number | string;
  meal_earned: number | string;
  meal_paid_before_payroll: number | string;
  meal_due: number | string;
  commission_rate_snapshot: number | string;
  commission_turnover_base: number | string;
  commission_base: number | string;
  commission_adjustment: number | string;
  commission_final: number | string;
  advance_balance_before: number | string;
  advance_deduction: number | string;
  other_bonus: number | string;
  other_deduction: number | string;
  payroll_expense_amount: number | string;
  net_pay: number | string;
  notes?: string | null;
  payment_splits?: PayrollPaymentSplit[];
  employee: Employee;
};

type PayrollPeriod = {
  id: number;
  period_start: string;
  period_end: string;
  status: string;
  turnover_snapshot: number | string;
  payrolls: PayrollRow[];
};

type Employee = {
  id: number;
  employee_code: string;
  name: string;
  base_salary: number | string;
  meal_rate: number | string;
  meal_payment_mode: "DAILY" | "ACCUMULATED";
  paid_leave_meal_days_per_month: number | string;
  commission_rate: number | string;
  advance_deduction_mode: "MANUAL" | "FIXED_MONTHLY";
  advance_monthly_deduction: number | string;
  start_date: string;
  is_active: boolean;
  notes?: string | null;
  attendances: Attendance[];
  meal_payouts: MealPayout[];
  advance_rows: AdvanceRow[];
  summary: {
    present_days: number;
    meal_earned_month: number;
    meal_paid_month: number;
    meal_balance: number;
    advance_balance: number;
  };
  payroll?: PayrollRow | null;
};

type DashboardResponse = {
  month: string;
  period_start: string;
  period_end: string;
  turnover: number;
  employees: Employee[];
  summary: {
    active_employees: number;
    meal_earned: number;
    meal_paid: number;
    meal_outstanding: number;
    advance_outstanding: number;
  };
};

type LegacyCandidate = {
  id: number;
  source: string;
  date: string;
  direction: string;
  category: string;
  amount: number;
  allocated_amount: number;
  available_amount: number;
  description?: string | null;
  account_name: string;
};

type CashToday = {
  id?: number;
  status?: string;
};

type TabKey = "DAILY" | "EMPLOYEES" | "ATTENDANCE" | "ADVANCE" | "PAYROLL";
type QuickAttendanceStatus = "PRESENT" | "HALF_DAY" | "LEAVE" | "ABSENT";
type QuickAttendanceOverride = { status?: QuickAttendanceStatus; source?: string };

type EmployeeForm = {
  id?: number;
  employee_code: string;
  name: string;
  base_salary: string;
  meal_rate: string;
  meal_payment_mode: "DAILY" | "ACCUMULATED";
  paid_leave_meal_days_per_month: string;
  commission_rate: string;
  advance_deduction_mode: "MANUAL" | "FIXED_MONTHLY";
  advance_monthly_deduction: string;
  start_date: string;
  is_active: boolean;
  notes: string;
};

const TODAY = new Date().toLocaleDateString("en-CA", {
  timeZone: "Asia/Jakarta",
});
const CURRENT_MONTH = TODAY.slice(0, 7);

function num(value: unknown) {
  const parsed = Number(value || 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function rupiah(value: unknown) {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(num(value));
}

function qty(value: unknown) {
  return new Intl.NumberFormat("id-ID", {
    maximumFractionDigits: 2,
  }).format(num(value));
}

function dateLabel(value?: string | null) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value.slice(0, 10);
  return date.toLocaleDateString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function dateKey(value?: string | null) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value.slice(0, 10);
  return date.toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" });
}

function apiMessage(error: unknown) {
  if (axios.isAxiosError(error)) {
    return error.response?.data?.message || "Permintaan gagal diproses";
  }
  return error instanceof Error ? error.message : "Permintaan gagal diproses";
}

function emptyEmployee(): EmployeeForm {
  return {
    employee_code: "",
    name: "",
    base_salary: "",
    meal_rate: "",
    meal_payment_mode: "DAILY",
    paid_leave_meal_days_per_month: "0",
    commission_rate: "1",
    advance_deduction_mode: "MANUAL",
    advance_monthly_deduction: "",
    start_date: TODAY,
    is_active: true,
    notes: "",
  };
}

const SOURCE_OPTIONS = [
  ["CASH_DRAWER", "Kas Laci"],
  ["CASH_STORAGE", "Kas Simpanan"],
  ["BUSINESS_BANK", "Rekening Usaha"],
  ["LEGACY_CASH_ENTRY", "Tautkan Kas Laci lama"],
  ["LEGACY_FINANCIAL_ENTRY", "Tautkan Keuangan Usaha lama"],
] as const;

export default function PayrollPage() {
  const toast = useToast();
  const { confirm } = useConfirm();
  const [month, setMonth] = useState(CURRENT_MONTH);
  const [tab, setTab] = useState<TabKey>("DAILY");
  const [dashboard, setDashboard] = useState<DashboardResponse | null>(null);
  const [period, setPeriod] = useState<PayrollPeriod | null>(null);
  const [cashToday, setCashToday] = useState<CashToday | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [employeeOpen, setEmployeeOpen] = useState(false);
  const [employeeForm, setEmployeeForm] = useState<EmployeeForm>(emptyEmployee);

  const [selectedEmployeeId, setSelectedEmployeeId] = useState<string>("");
  const [attendanceDate, setAttendanceDate] = useState(TODAY);
  const [attendanceStatus, setAttendanceStatus] = useState("PRESENT");
  const [mealEntitlement, setMealEntitlement] = useState("FULL");
  const [customMealAmount, setCustomMealAmount] = useState("");
  const [attendanceNotes, setAttendanceNotes] = useState("");

  const [mealAmount, setMealAmount] = useState("");
  const [mealSource, setMealSource] = useState("CASH_DRAWER");
  const [mealNotes, setMealNotes] = useState("");
  const [mealLegacyId, setMealLegacyId] = useState<string>("");
  const [mealReclassify, setMealReclassify] = useState(true);

  // Kasbon operasional adalah use-case utama. Default langsung ke Kasbon Baru
  // dari Kas Laci supaya source OPENING_BALANCE tidak ikut terbawa tanpa sengaja.
  const [advanceType, setAdvanceType] = useState("ADVANCE");
  const [advanceDirection, setAdvanceDirection] = useState("DEBIT");
  const [advanceAmount, setAdvanceAmount] = useState("");
  const [advanceDate, setAdvanceDate] = useState(TODAY);
  const [advanceSource, setAdvanceSource] = useState("CASH_DRAWER");
  const [advanceNotes, setAdvanceNotes] = useState("");
  const [advanceLegacyId, setAdvanceLegacyId] = useState<string>("");
  const [advanceReclassify, setAdvanceReclassify] = useState(true);

  const [legacyCandidates, setLegacyCandidates] = useState<LegacyCandidate[]>([]);
  const [legacyLoading, setLegacyLoading] = useState(false);

  const [bulkMealOpen, setBulkMealOpen] = useState(false);
  const [bulkMealSource, setBulkMealSource] = useState<"LEGACY_CASH_ENTRY" | "LEGACY_FINANCIAL_ENTRY">("LEGACY_CASH_ENTRY");
  const [bulkMealStart, setBulkMealStart] = useState(`${CURRENT_MONTH}-01`);
  const [bulkMealEnd, setBulkMealEnd] = useState(TODAY);
  const [bulkCandidates, setBulkCandidates] = useState<LegacyCandidate[]>([]);
  const [bulkAllocations, setBulkAllocations] = useState<Record<number, string>>({});
  const [bulkLoading, setBulkLoading] = useState(false);

  const [quickDate, setQuickDate] = useState(TODAY);
  const [quickBackfillOnly, setQuickBackfillOnly] = useState(false);
  const [quickOverrides, setQuickOverrides] = useState<Record<string, QuickAttendanceOverride>>({});

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      const [dashboardResponse, periodResponse, cashResponse] = await Promise.all([
        api.get<DashboardResponse>("/payroll/dashboard", { params: { month } }),
        api.get<PayrollPeriod | null>("/payroll/period", { params: { month } }),
        api.get<CashToday>("/cash/today").catch(() => ({ data: null as CashToday | null })),
      ]);
      setDashboard(dashboardResponse.data);
      setPeriod(periodResponse.data);
      setCashToday(cashResponse.data || null);
      if (!selectedEmployeeId && dashboardResponse.data.employees.length) {
        setSelectedEmployeeId(String(dashboardResponse.data.employees[0].id));
      }
    } catch (error) {
      toast.error("Gagal memuat modul karyawan", apiMessage(error));
    } finally {
      setLoading(false);
    }
  }, [month, selectedEmployeeId, toast]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadData();
    }, 0);

    return () => window.clearTimeout(timer);
  }, [loadData]);

  const employees = useMemo(() => dashboard?.employees ?? [], [dashboard?.employees]);
  const selectedEmployee = employees.find(
    (employee) => employee.id === Number(selectedEmployeeId),
  );

  const employeeOptions = useMemo<SearchableSelectOption[]>(
    () =>
      employees.map((employee) => ({
        value: employee.id,
        label: employee.name,
        description: `${employee.employee_code} · Uang makan ${rupiah(employee.meal_rate)}`,
        searchText: `${employee.name} ${employee.employee_code}`,
      })),
    [employees],
  );


  const quickEmployees = useMemo(
    () =>
      employees.filter(
        (employee) =>
          employee.is_active && dateKey(employee.start_date) <= quickDate,
      ),
    [employees, quickDate],
  );

  const quickValue = (employee: Employee) => {
    const key = `${quickDate}:${employee.id}`;
    const override = quickOverrides[key] || {};
    const existingAttendance = (employee.attendances || []).find(
      (row) => dateKey(row.work_date) === quickDate,
    );
    const existingPayouts = (employee.meal_payouts || []).filter(
      (row) => dateKey(row.payout_date) === quickDate,
    );
    const status = (override.status ||
      existingAttendance?.attendance_status ||
      "PRESENT") as QuickAttendanceStatus;
    const existingSource = existingPayouts.find((row) =>
      ["CASH_DRAWER", "CASH_STORAGE", "BUSINESS_BANK"].includes(row.source_type),
    )?.source_type;
    const source = override.source || existingSource || "CASH_DRAWER";
    const paidLeaveQuota = Math.max(
      Math.floor(num(employee.paid_leave_meal_days_per_month)),
      0,
    );
    const paidLeaveUsed = (employee.attendances || []).filter((attendance) => {
      const key = dateKey(attendance.work_date);
      return (
        key.startsWith(quickDate.slice(0, 7)) &&
        key !== quickDate &&
        attendance.attendance_status === "LEAVE" &&
        num(attendance.meal_amount) > 0
      );
    }).length;
    const paidLeaveEligible =
      status === "LEAVE" && paidLeaveQuota > 0 && paidLeaveUsed < paidLeaveQuota;
    const mealAmount =
      status === "PRESENT"
        ? num(employee.meal_rate)
        : status === "HALF_DAY"
          ? num(employee.meal_rate) / 2
          : paidLeaveEligible
            ? num(employee.meal_rate)
            : 0;
    const paidToday = existingPayouts.reduce(
      (sum, payout) => sum + num(payout.amount),
      0,
    );

    return {
      key,
      status,
      source,
      mealAmount,
      paidToday,
      existingAttendance,
      paidLeaveQuota,
      paidLeaveUsed,
      paidLeaveEligible,
    };
  };

  const updateQuickAttendance = (
    employeeId: number,
    changes: QuickAttendanceOverride,
  ) => {
    const key = `${quickDate}:${employeeId}`;
    setQuickOverrides((current) => ({
      ...current,
      [key]: { ...(current[key] || {}), ...changes },
    }));
  };

  const saveQuickAttendance = async () => {
    if (quickEmployees.length === 0) {
      toast.warning("Belum ada karyawan", "Tidak ada karyawan aktif pada tanggal ini.");
      return;
    }

    const requiresCashDrawer =
      !quickBackfillOnly &&
      quickEmployees.some((employee) => {
        const row = quickValue(employee);
        return (
          employee.meal_payment_mode === "DAILY" &&
          row.mealAmount > row.paidToday + 0.005 &&
          row.source === "CASH_DRAWER"
        );
      });

    if (requiresCashDrawer && (!cashToday?.id || cashToday.status !== "OPEN")) {
      toast.warning(
        "Kas Laci belum dibuka",
        "Buka Kas Laci terlebih dahulu atau pilih sumber lain untuk karyawan yang dibayar harian.",
      );
      return;
    }

    const confirmed = await confirm({
      title: quickBackfillOnly ? "Simpan backfill kehadiran?" : "Simpan absensi harian?",
      message: quickBackfillOnly
        ? `${dateLabel(quickDate)} · hanya mencatat kehadiran dan hak uang makan, tanpa membuat pengeluaran baru.`
        : `${dateLabel(quickDate)} · karyawan dengan metode dibayar harian akan otomatis dibayar sesuai statusnya.`,
      confirmText: "Simpan",
      cancelText: "Batal",
      variant: "warning",
    });
    if (!confirmed) return;

    try {
      setSaving(true);
      await api.post("/payroll/attendance/day", {
        work_date: quickDate,
        cash_session_id: cashToday?.id || null,
        entries: quickEmployees.map((employee) => {
          const row = quickValue(employee);
          return {
            employee_id: employee.id,
            attendance_status: row.status,
            source_type: row.source,
            record_payment: !quickBackfillOnly,
          };
        }),
      });
      toast.success(
        "Absensi tersimpan",
        quickBackfillOnly
          ? "Kehadiran tersimpan tanpa membuat pengeluaran baru. Tautkan pembayaran lama melalui Backfill Uang Makan Massal."
          : "Kehadiran dan pembayaran uang makan harian sudah diproses.",
      );
      await loadData();
    } catch (error) {
      toast.error("Absensi gagal disimpan", apiMessage(error));
    } finally {
      setSaving(false);
    }
  };

  const legacyOptions = useMemo<SearchableSelectOption[]>(
    () =>
      legacyCandidates
        .filter((candidate) => candidate.available_amount > 0)
        .map((candidate) => ({
          value: candidate.id,
          label: `${candidate.account_name} · ${rupiah(candidate.available_amount)}`,
          description: `${dateLabel(candidate.date)} · ${candidate.category} · ${candidate.description || "Tanpa keterangan"}`,
          searchText: `${candidate.category} ${candidate.description || ""} ${candidate.account_name}`,
        })),
    [legacyCandidates],
  );

  const loadLegacyCandidates = useCallback(
    async (source: string) => {
      if (!["LEGACY_CASH_ENTRY", "LEGACY_FINANCIAL_ENTRY"].includes(source)) {
        setLegacyCandidates([]);
        return;
      }
      try {
        setLegacyLoading(true);
        const response = await api.get<LegacyCandidate[]>("/payroll/link-candidates", {
          params: {
            source: source === "LEGACY_CASH_ENTRY" ? "CASH" : "FINANCE",
            startDate: `${month}-01`,
            endDate: TODAY,
          },
        });
        setLegacyCandidates(response.data || []);
      } catch (error) {
        toast.error("Transaksi lama gagal dimuat", apiMessage(error));
      } finally {
        setLegacyLoading(false);
      }
    },
    [month, toast],
  );

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadLegacyCandidates(mealSource);
    }, 0);

    return () => window.clearTimeout(timer);
  }, [loadLegacyCandidates, mealSource]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadLegacyCandidates(advanceSource);
    }, 0);

    return () => window.clearTimeout(timer);
  }, [advanceSource, loadLegacyCandidates]);

  const loadBulkMealCandidates = useCallback(async () => {
    if (!bulkMealOpen || !selectedEmployee) return;
    try {
      setBulkLoading(true);
      const response = await api.get<LegacyCandidate[]>("/payroll/link-candidates", {
        params: {
          source: bulkMealSource === "LEGACY_CASH_ENTRY" ? "CASH" : "FINANCE",
          startDate: bulkMealStart,
          endDate: bulkMealEnd,
        },
      });
      const rows = (response.data || []).filter(
        (candidate) => candidate.direction === "OUT" && candidate.available_amount > 0,
      );
      setBulkCandidates(rows);

      const attendanceByDate = new Map<string, number>();
      for (const row of selectedEmployee.attendances || []) {
        const key = dateKey(row.work_date);
        if (key < bulkMealStart || key > bulkMealEnd) continue;
        attendanceByDate.set(
          key,
          num(attendanceByDate.get(key)) + num(row.meal_amount),
        );
      }
      const paidByDate = new Map<string, number>();
      for (const row of selectedEmployee.meal_payouts || []) {
        const key = dateKey(row.payout_date);
        if (key < bulkMealStart || key > bulkMealEnd) continue;
        paidByDate.set(key, num(paidByDate.get(key)) + num(row.amount));
      }

      const next: Record<number, string> = {};
      for (const candidate of rows) {
        const key = dateKey(candidate.date);
        const due = Math.max(
          num(attendanceByDate.get(key)) - num(paidByDate.get(key)),
          0,
        );
        if (due > 0) {
          next[candidate.id] = String(
            Math.min(due, num(candidate.available_amount)),
          );
        }
      }
      setBulkAllocations(next);
    } catch (error) {
      toast.error("Backfill uang makan gagal dimuat", apiMessage(error));
    } finally {
      setBulkLoading(false);
    }
  }, [
    bulkMealEnd,
    bulkMealOpen,
    bulkMealSource,
    bulkMealStart,
    selectedEmployee,
    toast,
  ]);

  useEffect(() => {
    if (!bulkMealOpen) return;
    const timer = window.setTimeout(() => {
      void loadBulkMealCandidates();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [bulkMealOpen, loadBulkMealCandidates]);

  const submitBulkMealBackfill = async () => {
    if (!selectedEmployeeId) return;
    const allocations = bulkCandidates
      .map((candidate) => ({
        payout_date: dateKey(candidate.date),
        amount: num(bulkAllocations[candidate.id]),
        legacy_entry_id: candidate.id,
      }))
      .filter((row) => row.amount > 0);

    if (allocations.length === 0) {
      toast.warning("Belum ada alokasi", "Isi nominal pada transaksi yang ingin ditautkan.");
      return;
    }

    const total = allocations.reduce((sum, row) => sum + row.amount, 0);
    const confirmed = await confirm({
      title: "Tautkan uang makan massal?",
      message: `${allocations.length} transaksi lama · total ${rupiah(total)}. Saldo kas tidak akan berubah lagi.`,
      confirmText: "Tautkan",
      cancelText: "Batal",
      variant: "warning",
    });
    if (!confirmed) return;

    try {
      setSaving(true);
      const response = await api.post("/payroll/meal-payouts/bulk-legacy", {
        employee_id: Number(selectedEmployeeId),
        source_type: bulkMealSource,
        reclassify_legacy: true,
        notes: `Backfill uang makan ${bulkMealStart} s/d ${bulkMealEnd}`,
        allocations,
      });
      toast.success(
        "Backfill uang makan selesai",
        `${response.data?.count || allocations.length} transaksi ditautkan · ${rupiah(response.data?.total || total)}.`,
      );
      setBulkMealOpen(false);
      await loadData();
    } catch (error) {
      toast.error("Backfill massal gagal", apiMessage(error));
    } finally {
      setSaving(false);
    }
  };

  const openCreateEmployee = () => {
    setEmployeeForm(emptyEmployee());
    setEmployeeOpen(true);
  };

  const openEditEmployee = (employee: Employee) => {
    setEmployeeForm({
      id: employee.id,
      employee_code: employee.employee_code,
      name: employee.name,
      base_salary: String(num(employee.base_salary)),
      meal_rate: String(num(employee.meal_rate)),
      meal_payment_mode: employee.meal_payment_mode,
      paid_leave_meal_days_per_month: String(
        Math.max(Math.floor(num(employee.paid_leave_meal_days_per_month)), 0),
      ),
      commission_rate: String(num(employee.commission_rate) * 100),
      advance_deduction_mode: employee.advance_deduction_mode || "MANUAL",
      advance_monthly_deduction: String(num(employee.advance_monthly_deduction)),
      start_date: String(employee.start_date).slice(0, 10),
      is_active: employee.is_active,
      notes: employee.notes || "",
    });
    setEmployeeOpen(true);
  };

  const saveEmployee = async () => {
    if (!employeeForm.name.trim()) {
      toast.warning("Nama belum diisi", "Masukkan nama karyawan.");
      return;
    }
    try {
      setSaving(true);
      const payload = {
        ...employeeForm,
        base_salary: num(employeeForm.base_salary),
        meal_rate: num(employeeForm.meal_rate),
        paid_leave_meal_days_per_month: Math.max(
          Math.floor(num(employeeForm.paid_leave_meal_days_per_month)),
          0,
        ),
        commission_rate: num(employeeForm.commission_rate),
        advance_monthly_deduction: num(employeeForm.advance_monthly_deduction),
      };
      if (employeeForm.id) {
        await api.put(`/payroll/employees/${employeeForm.id}`, payload);
      } else {
        await api.post("/payroll/employees", payload);
      }
      toast.success("Data karyawan tersimpan");
      setEmployeeOpen(false);
      await loadData();
    } catch (error) {
      toast.error("Karyawan gagal disimpan", apiMessage(error));
    } finally {
      setSaving(false);
    }
  };

  const saveAttendance = async () => {
    if (!selectedEmployeeId) return;
    try {
      setSaving(true);
      await api.post("/payroll/attendance", {
        employee_id: Number(selectedEmployeeId),
        work_date: attendanceDate,
        attendance_status: attendanceStatus,
        meal_entitlement: mealEntitlement,
        custom_meal_amount:
          mealEntitlement === "CUSTOM" ? num(customMealAmount) : null,
        notes: attendanceNotes.trim() || null,
      });
      toast.success("Kehadiran disimpan");
      setAttendanceNotes("");
      await loadData();
    } catch (error) {
      toast.error("Kehadiran gagal disimpan", apiMessage(error));
    } finally {
      setSaving(false);
    }
  };

  const payMeal = async () => {
    if (!selectedEmployeeId || num(mealAmount) <= 0) {
      toast.warning("Nominal belum benar", "Masukkan jumlah uang makan.");
      return;
    }
    if (mealSource === "CASH_DRAWER" && (!cashToday?.id || cashToday.status !== "OPEN")) {
      toast.warning("Kas Laci belum dibuka", "Buka sesi Kas Harian terlebih dahulu.");
      return;
    }
    try {
      setSaving(true);
      await api.post("/payroll/meal-payouts", {
        employee_id: Number(selectedEmployeeId),
        payout_date: attendanceDate,
        amount: num(mealAmount),
        source_type: mealSource,
        cash_session_id: cashToday?.id || null,
        legacy_entry_id: Number(mealLegacyId) || null,
        reclassify_legacy: mealReclassify,
        notes: mealNotes.trim() || null,
      });
      toast.success("Uang makan dicatat");
      setMealAmount("");
      setMealNotes("");
      setMealLegacyId("");
      await loadData();
    } catch (error) {
      toast.error("Uang makan gagal dicatat", apiMessage(error));
    } finally {
      setSaving(false);
    }
  };

  const createAdvance = async () => {
    if (!selectedEmployeeId || num(advanceAmount) <= 0) {
      toast.warning("Nominal belum benar", "Masukkan nominal kasbon.");
      return;
    }
    if (advanceSource === "CASH_DRAWER" && (!cashToday?.id || cashToday.status !== "OPEN")) {
      toast.warning("Kas Laci belum dibuka", "Buka sesi Kas Harian terlebih dahulu.");
      return;
    }
    try {
      setSaving(true);
      await api.post("/payroll/advances", {
        employee_id: Number(selectedEmployeeId),
        transaction_date: advanceDate,
        transaction_type: advanceType,
        direction: advanceDirection,
        amount: num(advanceAmount),
        source_type: advanceSource,
        cash_session_id: cashToday?.id || null,
        legacy_entry_id: Number(advanceLegacyId) || null,
        reclassify_legacy: advanceReclassify,
        notes: advanceNotes.trim() || null,
      });
      toast.success("Kasbon diperbarui");
      setAdvanceAmount("");
      setAdvanceNotes("");
      setAdvanceLegacyId("");
      await loadData();
    } catch (error) {
      toast.error("Kasbon gagal dicatat", apiMessage(error));
    } finally {
      setSaving(false);
    }
  };

  const generatePayroll = async () => {
    const accepted = await confirm({
      title: "Hitung payroll bulan ini?",
      message: "Sistem akan mengambil gaji, absensi, uang makan, dan kasbon. Dasar omzet komisi diisi manual per karyawan setelah payroll dibuat.",
      confirmText: "Hitung",
      cancelText: "Batal",
      variant: "warning",
    });
    if (!accepted) return;
    try {
      setSaving(true);
      await api.post("/payroll/generate", { month });
      toast.success("Payroll berhasil dihitung");
      await loadData();
    } catch (error) {
      toast.error("Payroll gagal dihitung", apiMessage(error));
    } finally {
      setSaving(false);
    }
  };

  const updatePayroll = async (row: PayrollRow, changes: Partial<PayrollRow>) => {
    try {
      setSaving(true);
      await api.patch(`/payroll/rows/${row.id}`, {
        commission_turnover_base:
          changes.commission_turnover_base ?? row.commission_turnover_base,
        commission_adjustment:
          changes.commission_adjustment ?? row.commission_adjustment,
        advance_deduction: changes.advance_deduction ?? row.advance_deduction,
        other_bonus: changes.other_bonus ?? row.other_bonus,
        other_deduction: changes.other_deduction ?? row.other_deduction,
        adjustment_reason: changes.notes ?? row.notes,
      });
      toast.success("Penyesuaian payroll tersimpan");
      await loadData();
    } catch (error) {
      toast.error("Payroll gagal diperbarui", apiMessage(error));
    } finally {
      setSaving(false);
    }
  };

  const finalizePayroll = async () => {
    if (!period) return;
    const accepted = await confirm({
      title: "Finalisasi payroll?",
      message: "Setelah finalisasi, absensi dan nominal payroll periode ini dikunci.",
      confirmText: "Finalisasi",
      cancelText: "Batal",
      variant: "warning",
    });
    if (!accepted) return;
    try {
      setSaving(true);
      await api.post(`/payroll/periods/${period.id}/finalize`, {});
      toast.success("Payroll difinalisasi");
      await loadData();
    } catch (error) {
      toast.error("Finalisasi gagal", apiMessage(error));
    } finally {
      setSaving(false);
    }
  };

  const payPayroll = async (
    row: PayrollRow,
    splits: Array<{ source_type: string; amount: number }>,
  ) => {
    const normalizedSplits = splits.filter((split) => num(split.amount) > 0);
    const splitTotal = normalizedSplits.reduce((sum, split) => sum + num(split.amount), 0);

    if (Math.abs(splitTotal - num(row.net_pay)) > 0.01) {
      toast.warning(
        "Total split belum sesuai",
        `Total pembayaran ${rupiah(splitTotal)} harus sama dengan gaji bersih ${rupiah(row.net_pay)}.`,
      );
      return;
    }

    if (
      normalizedSplits.some((split) => split.source_type === "CASH_DRAWER") &&
      (!cashToday?.id || cashToday.status !== "OPEN")
    ) {
      toast.warning(
        "Kas Laci belum dibuka",
        "Buka sesi Kas Harian terlebih dahulu untuk bagian pembayaran cash.",
      );
      return;
    }

    const splitLabel = normalizedSplits
      .map((split) => {
        const label = SOURCE_OPTIONS.find(([value]) => value === split.source_type)?.[1] || split.source_type;
        return `${label} ${rupiah(split.amount)}`;
      })
      .join(" + ");

    const accepted = await confirm({
      title: `Bayar gaji ${row.employee.name}?`,
      message: `${rupiah(row.net_pay)} melalui ${splitLabel || "tanpa pembayaran"}`,
      confirmText: "Bayar",
      cancelText: "Batal",
      variant: "warning",
    });
    if (!accepted) return;

    try {
      setSaving(true);
      await api.post(`/payroll/rows/${row.id}/pay`, {
        splits: normalizedSplits,
        cash_session_id: cashToday?.id || null,
        payment_date: TODAY,
      });
      toast.success("Gaji berhasil dibayar");
      await loadData();
    } catch (error) {
      toast.error("Pembayaran gaji gagal", apiMessage(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <main className="studio-final bqfo-payroll live-payroll-workspace w-full max-w-none space-y-4">
      <LiveSettingsShell section="PAYROLL">
      <section className="bqfo-payroll-hero rounded-3xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] p-5 shadow-xl">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <Users className="size-5 text-violet-300" />
              <h1 className="text-xl font-black text-[rgb(var(--btp-text))]">
                Karyawan & Penggajian
              </h1>
            </div>
            <p className="mt-2 max-w-3xl text-sm font-semibold text-[rgb(var(--btp-text-soft))]">
              Kelola kehadiran, hak uang makan, kasbon sebagai piutang karyawan, cicilan kasbon saat gajian, dasar omzet komisi manual, dan payroll bulanan tanpa menggandakan transaksi lama.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="month"
              value={month}
              onChange={(event) => setMonth(event.target.value)}
              className="h-10 rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2))] px-3 text-xs font-black text-[rgb(var(--btp-text))]"
            />
            <button
              type="button"
              onClick={() => void loadData()}
              disabled={loading}
              className="inline-flex h-10 items-center gap-2 rounded-xl border border-[rgb(var(--btp-border))] px-4 text-xs font-black text-[rgb(var(--btp-text-muted))] disabled:opacity-50"
            >
              <RefreshCw className={`size-4 ${loading ? "animate-spin" : ""}`} />
              Refresh
            </button>
          </div>
        </div>

      </section>
      <section className="bqfo-payroll-summary studio-payroll-summary grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          <Metric label="Karyawan Aktif" value={loading || !dashboard ? "—" : String(dashboard.summary.active_employees || 0)} icon={<Users className="size-5" />} />
          <Metric label="Omzet Bulan Ini" value={loading || !dashboard ? "—" : rupiah(dashboard.turnover)} icon={<CircleDollarSign className="size-5" />} />
          <Metric label="Hak Uang Makan" value={loading || !dashboard ? "—" : rupiah(dashboard.summary.meal_earned)} icon={<Utensils className="size-5" />} />
          <Metric label="Belum Dibayar" value={loading || !dashboard ? "—" : rupiah(dashboard.summary.meal_outstanding)} icon={<Banknote className="size-5" />} />
          <Metric label="Kasbon Aktif" value={loading || !dashboard ? "—" : rupiah(dashboard.summary.advance_outstanding)} icon={<CreditCard className="size-5" />} />
      </section>

      <section className="bqfo-payroll-tabs rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] p-2">
        <div className="flex flex-wrap gap-1">
          {([
            ["DAILY", "Absensi Harian", CalendarCheck],
            ["EMPLOYEES", "Karyawan", Users],
            ["ATTENDANCE", "Detail Uang Makan", Utensils],
            ["ADVANCE", "Kasbon", CreditCard],
            ["PAYROLL", "Penggajian", WalletCards],
          ] as Array<[TabKey, string, typeof Users]>).map(([value, label, Icon]) => (
            <button
              key={value}
              type="button"
              onClick={() => setTab(value)} aria-pressed={tab === value}
              className={`bqfo-payroll-tab inline-flex h-10 items-center gap-2 rounded-xl px-4 text-xs font-black transition ${
                tab === value
                  ? "bqfo-payroll-tab-active bg-[rgb(var(--btp-primary))] text-white"
                  : "text-[rgb(var(--btp-text-muted))] hover:bg-[rgb(var(--btp-surface-2))]"
              }`}
            >
              <Icon className="size-4" /> {label}
            </button>
          ))}
        </div>
      </section>

      {loading ? (
        <section className="h-72 animate-pulse rounded-3xl bg-white/[0.035]" />
      ) : tab === "DAILY" ? (
        <section className="space-y-4">
          <Panel title="Absensi Harian Cepat" icon={<CalendarCheck className="size-5" />}>
            <div className="bqfo-payroll-attendance-controls grid gap-3 lg:grid-cols-[220px_1fr_auto] lg:items-end">
              <Field label="Tanggal">
                <input
                  type="date"
                  value={quickDate}
                  onChange={(event) => setQuickDate(event.target.value)}
                  className="input"
                />
              </Field>
              <label className="flex min-h-11 items-center gap-3 rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.45)] px-4 py-3 text-xs font-semibold text-[rgb(var(--btp-text-muted))]">
                <input
                  type="checkbox"
                  checked={quickBackfillOnly}
                  onChange={(event) => setQuickBackfillOnly(event.target.checked)}
                />
                <span>
                  <strong className="block text-[rgb(var(--btp-text))]">Mode Backfill / data lama</strong>
                  Hanya catat kehadiran dan hak makan. Jangan membuat pengeluaran baru.
                </span>
              </label>
              <button
                type="button"
                onClick={() => void saveQuickAttendance()}
                disabled={saving || quickEmployees.length === 0}
                className="primary-button lg:w-auto"
              >
                <Save className="size-4" /> Simpan Semua
              </button>
            </div>

            {quickBackfillOnly && (
              <div className="mt-3 rounded-xl border border-violet-400/20 bg-violet-500/[0.07] px-4 py-3 text-xs font-semibold leading-5 text-violet-200/85">
                Cocok untuk 1–9 Agustus yang sudah pernah dibayar lewat CashPage. Setelah kehadiran selesai, gunakan <strong>Detail Uang Makan → Backfill Uang Makan Massal</strong> untuk menautkan pengeluaran lama.
              </div>
            )}

            <div className="mt-4 space-y-3">
              {quickEmployees.length === 0 ? (
                <Empty text="Tidak ada karyawan aktif pada tanggal ini." />
              ) : (
                quickEmployees.map((employee) => {
                  const row = quickValue(employee);
                  const daily = employee.meal_payment_mode === "DAILY";
                  return (
                    <article
                      key={employee.id}
                      className="bqfo-payroll-employee-card rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.35)] p-4"
                    >
                      <div className="bqfo-payroll-attendance-row grid gap-4 xl:grid-cols-[minmax(180px,.8fr)_minmax(360px,1.3fr)_minmax(180px,.75fr)] xl:items-center">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-sm font-black text-[rgb(var(--btp-text))]">{employee.name}</h3>
                            {row.existingAttendance && (
                              <span className="rounded-full border border-emerald-400/20 bg-emerald-500/10 px-2 py-0.5 text-[9px] font-black text-emerald-300">SUDAH TERSIMPAN</span>
                            )}
                          </div>
                          <p className="mt-1 text-[10px] font-semibold text-[rgb(var(--btp-text-soft))]">
                            Uang makan penuh {rupiah(employee.meal_rate)} · {daily ? "Dibayar harian" : "Dikumpulkan"}
                          </p>
                        </div>

                        <div className="bqfo-payroll-attendance-options grid grid-cols-2 gap-2 sm:grid-cols-4">
                          {([
                            ["PRESENT", "Masuk", `Full ${rupiah(employee.meal_rate)}`],
                            ["HALF_DAY", "Setengah", `${rupiah(num(employee.meal_rate) / 2)}`],
                            [
                              "LEAVE",
                              "Libur / Izin",
                              row.paidLeaveEligible
                                ? `Full ${rupiah(employee.meal_rate)} · ${row.paidLeaveUsed + 1}/${row.paidLeaveQuota}`
                                : row.paidLeaveQuota > 0
                                  ? `Jatah habis ${row.paidLeaveUsed}/${row.paidLeaveQuota}`
                                  : "Rp0",
                            ],
                            ["ABSENT", "Tidak Masuk", "Rp0"],
                          ] as Array<[QuickAttendanceStatus, string, string]>).map(([value, label, sub]) => (
                            <button
                              key={value}
                              type="button"
                              onClick={() => updateQuickAttendance(employee.id, { status: value })}
                              className={`rounded-xl border px-3 py-2.5 text-left transition ${
                                row.status === value
                                  ? value === "ABSENT"
                                    ? "border-rose-400/40 bg-rose-500/10"
                                    : "border-amber-400/40 bg-amber-500/10"
                                  : "border-[rgb(var(--btp-border))] hover:bg-[rgb(var(--btp-surface-2))]"
                              }`}
                            >
                              <span className="block text-xs font-black text-[rgb(var(--btp-text))]">{label}</span>
                              <span className="mt-0.5 block text-[9px] font-semibold text-[rgb(var(--btp-text-soft))]">{sub}</span>
                            </button>
                          ))}
                        </div>

                        <div>
                          {daily ? (
                            quickBackfillOnly ? (
                              <div className="rounded-xl border border-violet-400/20 bg-violet-500/[0.06] px-3 py-2.5">
                                <p className="text-[9px] font-black uppercase tracking-[0.12em] text-violet-300">Pembayaran</p>
                                <p className="mt-1 text-xs font-black text-[rgb(var(--btp-text))]">Tidak dibuat</p>
                                <p className="mt-1 text-[9px] font-semibold text-[rgb(var(--btp-text-soft))]">Tautkan transaksi lama setelah backfill.</p>
                              </div>
                            ) : row.mealAmount > 0 ? (
                              <Field label={`Bayar ${rupiah(Math.max(row.mealAmount - row.paidToday, 0))}`}>
                                <select
                                  value={row.source}
                                  onChange={(event) => updateQuickAttendance(employee.id, { source: event.target.value })}
                                  className="input"
                                >
                                  <option value="CASH_DRAWER">Kas Laci</option>
                                  <option value="CASH_STORAGE">Kas Simpanan</option>
                                  <option value="BUSINESS_BANK">Rekening Usaha</option>
                                </select>
                              </Field>
                            ) : (
                              <div className="rounded-xl border border-[rgb(var(--btp-border))] px-3 py-2.5 text-xs font-black text-[rgb(var(--btp-text-soft))]">Tidak ada uang makan</div>
                            )
                          ) : (
                            <div className="rounded-xl border border-emerald-400/20 bg-emerald-500/[0.06] px-3 py-2.5">
                              <p className="text-[9px] font-black uppercase tracking-[0.12em] text-emerald-300">Masuk saldo</p>
                              <p className="mt-1 text-sm font-black text-[rgb(var(--btp-text))]">+{rupiah(row.mealAmount)}</p>
                              <p className="mt-1 text-[9px] font-semibold text-[rgb(var(--btp-text-soft))]">Tidak ada uang keluar sekarang.</p>
                            </div>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })
              )}
            </div>
          </Panel>
        </section>
      ) : tab === "EMPLOYEES" ? (
        <EmployeeTab employees={employees} onCreate={openCreateEmployee} onEdit={openEditEmployee} />
      ) : tab === "ATTENDANCE" ? (
        <section className="bqfo-payroll-two-panels grid gap-4 xl:grid-cols-2">
          <Panel title="Kehadiran & Hak Uang Makan" icon={<CalendarCheck className="size-5" />}>
            <EmployeePicker value={selectedEmployeeId} options={employeeOptions} onChange={setSelectedEmployeeId} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Tanggal"><input type="date" value={attendanceDate} onChange={(e) => setAttendanceDate(e.target.value)} className="input" /></Field>
              <Field label="Status Kerja">
                <select value={attendanceStatus} onChange={(e) => setAttendanceStatus(e.target.value)} className="input">
                  <option value="PRESENT">Masuk penuh</option>
                  <option value="HALF_DAY">Setengah hari</option>
                  <option value="ABSENT">Tidak masuk</option>
                  <option value="LEAVE">Izin</option>
                  <option value="SICK">Sakit</option>
                </select>
              </Field>
              <Field label="Hak Uang Makan">
                <select value={mealEntitlement} onChange={(e) => setMealEntitlement(e.target.value)} className="input">
                  <option value="FULL">Penuh</option>
                  <option value="HALF">Setengah</option>
                  <option value="NONE">Tidak ada</option>
                  <option value="CUSTOM">Nominal khusus</option>
                </select>
              </Field>
              <Field label="Nominal Khusus">
                <input value={customMealAmount} onChange={(e) => setCustomMealAmount(e.target.value.replace(/\D/g, ""))} disabled={mealEntitlement !== "CUSTOM"} placeholder="0" className="input disabled:opacity-40" />
              </Field>
            </div>
            <Field label="Catatan"><textarea value={attendanceNotes} onChange={(e) => setAttendanceNotes(e.target.value)} rows={2} className="textarea" placeholder="Contoh: pulang setelah makan siang" /></Field>
            <button type="button" onClick={() => void saveAttendance()} disabled={saving || !selectedEmployeeId} className="primary-button"><Save className="size-4" /> Simpan Kehadiran</button>

            <div className="mt-5 border-t border-[rgb(var(--btp-border))] pt-4">
              <p className="text-xs font-black text-[rgb(var(--btp-text))]">Riwayat bulan ini</p>
              <div className="mt-2 max-h-64 space-y-2 overflow-auto">
                {(selectedEmployee?.attendances || []).length === 0 ? <Empty text="Belum ada kehadiran." /> : selectedEmployee?.attendances.map((row) => (
                  <div key={row.id} className="flex items-center justify-between gap-3 rounded-xl border border-[rgb(var(--btp-border))] p-3">
                    <div><p className="text-xs font-black text-[rgb(var(--btp-text))]">{dateLabel(row.work_date)} · {labelize(row.attendance_status)}</p><p className="mt-1 text-[10px] text-[rgb(var(--btp-text-soft))]">{labelize(row.meal_entitlement)} · {row.notes || "-"}</p></div>
                    <p className="text-xs font-black text-amber-300">{rupiah(row.meal_amount)}</p>
                  </div>
                ))}
              </div>
            </div>
          </Panel>

          <Panel title="Ambil / Bayar Saldo Uang Makan" icon={<Utensils className="size-5" />}>
            <div className="rounded-2xl border border-amber-400/20 bg-amber-500/[0.06] p-4">
              <p className="text-[10px] font-black uppercase tracking-[0.12em] text-amber-300">Saldo tersedia</p>
              <p className="mt-2 text-2xl font-black text-[rgb(var(--btp-text))]">{rupiah(selectedEmployee?.summary.meal_balance)}</p>
              <p className="mt-1 text-xs font-semibold text-[rgb(var(--btp-text-soft))]">Metode: {selectedEmployee?.meal_payment_mode === "ACCUMULATED" ? "Dikumpulkan sampai gajian" : "Dibayar harian"}</p>
              <p className="mt-2 text-[10px] font-semibold leading-4 text-emerald-300/90">Hak uang makan sudah menjadi biaya saat absensi disimpan. Pengambilan saldo hanya mengurangi kas dan saldo hak, tidak memotong profit lagi.</p>
            </div>
            <Field label="Nominal Dibayar"><input value={mealAmount} onChange={(e) => setMealAmount(e.target.value.replace(/\D/g, ""))} className="input" placeholder="0" /></Field>
            <Field label="Sumber / Riwayat">
              <select value={mealSource} onChange={(e) => { setMealSource(e.target.value); setMealLegacyId(""); }} className="input">
                {SOURCE_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </Field>
            {mealSource.startsWith("LEGACY_") && (
              <>
                <Field label="Transaksi Lama">
                  <SearchableSelect value={mealLegacyId} onChange={(value) => setMealLegacyId(String(value || ""))} options={legacyOptions} placeholder={legacyLoading ? "Memuat..." : "Pilih pengeluaran lama"} searchable clearable />
                </Field>
                <label className="flex items-start gap-2 rounded-xl border border-[rgb(var(--btp-border))] p-3 text-xs font-semibold text-[rgb(var(--btp-text-muted))]">
                  <input type="checkbox" checked={mealReclassify} onChange={(e) => setMealReclassify(e.target.checked)} />
                  Reklasifikasi transaksi lama sebagai Uang Makan Karyawan tanpa mengubah saldo kas.
                </label>
              </>
            )}
            <Field label="Catatan"><textarea value={mealNotes} onChange={(e) => setMealNotes(e.target.value)} rows={2} className="textarea" placeholder="Contoh: uang makan 1–6 Agustus" /></Field>
            <button type="button" onClick={() => void payMeal()} disabled={saving || !selectedEmployeeId} className="primary-button"><Banknote className="size-4" /> Catat Pembayaran</button>
            <button type="button" onClick={() => setBulkMealOpen(true)} disabled={saving || !selectedEmployeeId} className="secondary-button w-full"><ListChecks className="size-4" /> Backfill Uang Makan Massal</button>
            <div className="mt-5 border-t border-[rgb(var(--btp-border))] pt-4">
              <p className="text-xs font-black text-[rgb(var(--btp-text))]">Pembayaran bulan ini</p>
              <div className="mt-2 space-y-2">
                {(selectedEmployee?.meal_payouts || []).length === 0 ? <Empty text="Belum ada pembayaran." /> : selectedEmployee?.meal_payouts.map((row) => (
                  <div key={row.id} className="flex justify-between rounded-xl border border-[rgb(var(--btp-border))] p-3 text-xs"><span>{dateLabel(row.payout_date)} · {labelize(row.source_type)}</span><strong>{rupiah(row.amount)}</strong></div>
                ))}
              </div>
            </div>
          </Panel>
        </section>
      ) : tab === "ADVANCE" ? (
        <section className="bqfo-payroll-two-panels grid gap-4 xl:grid-cols-[minmax(0,.85fr)_minmax(0,1.15fr)]">
          <Panel title="Catat Kasbon / Saldo Awal" icon={<CreditCard className="size-5" />}>
            <EmployeePicker value={selectedEmployeeId} options={employeeOptions} onChange={setSelectedEmployeeId} />
            <div className="rounded-2xl border border-rose-400/20 bg-rose-500/[0.06] p-4">
              <p className="text-[10px] font-black uppercase tracking-[0.12em] text-rose-300">Saldo Kasbon</p>
              <p className="mt-2 text-2xl font-black text-[rgb(var(--btp-text))]">{rupiah(selectedEmployee?.summary.advance_balance)}</p>
              <p className="mt-2 text-[10px] font-semibold leading-4 text-violet-300/90">Kasbon adalah piutang karyawan: uang keluar dari kas/bank, tetapi tidak mengurangi profit. Cicilan payroll hanya mengurangi saldo kasbon dan gaji bersih.</p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Jenis">
                <select
                  value={advanceType}
                  onChange={(e) => {
                    const value = e.target.value;
                    setAdvanceType(value);
                    setAdvanceLegacyId("");

                    if (value === "OPENING") {
                      setAdvanceSource("OPENING_BALANCE");
                      setAdvanceDirection("DEBIT");
                      return;
                    }

                    // Jangan biarkan OPENING_BALANCE tertinggal ketika user
                    // berpindah dari Saldo Awal ke Kasbon Baru/Pengembalian.
                    if (advanceSource === "OPENING_BALANCE") {
                      setAdvanceSource("CASH_DRAWER");
                    }

                    if (value === "REPAYMENT") {
                      setAdvanceDirection("CREDIT");
                    } else if (value === "ADVANCE") {
                      setAdvanceDirection("DEBIT");
                    }
                  }}
                  className="input"
                >
                  <option value="ADVANCE">Kasbon baru</option>
                  <option value="REPAYMENT">Pengembalian kasbon</option>
                  <option value="OPENING">Saldo awal kasbon</option>
                  <option value="ADJUSTMENT">Koreksi manual</option>
                </select>
              </Field>
              <Field label="Tanggal"><input type="date" value={advanceDate} onChange={(e) => setAdvanceDate(e.target.value)} className="input" /></Field>
              <Field label="Arah Saldo">
                <select value={advanceDirection} onChange={(e) => setAdvanceDirection(e.target.value)} disabled={advanceType !== "ADJUSTMENT"} className="input disabled:opacity-50"><option value="DEBIT">Tambah kasbon</option><option value="CREDIT">Kurangi kasbon</option></select>
              </Field>
              <Field label="Nominal"><input value={advanceAmount} onChange={(e) => setAdvanceAmount(e.target.value.replace(/\D/g, ""))} className="input" placeholder="0" /></Field>
            </div>
            <Field label="Sumber Dana / Riwayat">
              <select value={advanceSource} disabled={advanceType === "OPENING"} onChange={(e) => { setAdvanceSource(e.target.value); setAdvanceLegacyId(""); }} className="input disabled:opacity-50">
                {advanceType === "OPENING" && <option value="OPENING_BALANCE">Saldo awal — tidak mengubah kas</option>}
                {SOURCE_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </Field>
            {advanceSource.startsWith("LEGACY_") && (
              <>
                <Field label="Transaksi Lama"><SearchableSelect value={advanceLegacyId} onChange={(value) => setAdvanceLegacyId(String(value || ""))} options={legacyOptions} placeholder={legacyLoading ? "Memuat..." : "Pilih transaksi lama"} searchable clearable /></Field>
                <label className="flex items-start gap-2 rounded-xl border border-[rgb(var(--btp-border))] p-3 text-xs font-semibold text-[rgb(var(--btp-text-muted))]"><input type="checkbox" checked={advanceReclassify} onChange={(e) => setAdvanceReclassify(e.target.checked)} /> Reklasifikasi sebagai piutang kasbon, tidak mengurangi profit.</label>
              </>
            )}
            <Field label="Catatan"><textarea value={advanceNotes} onChange={(e) => setAdvanceNotes(e.target.value)} rows={3} className="textarea" placeholder="Contoh: saldo kasbon sebelum modul aktif" /></Field>
            <button type="button" onClick={() => void createAdvance()} disabled={saving || !selectedEmployeeId} className="primary-button"><Save className="size-4" /> Simpan Kasbon</button>
          </Panel>
          <Panel title="Riwayat Kasbon" icon={<WalletCards className="size-5" />}>
            <EmployeePicker value={selectedEmployeeId} options={employeeOptions} onChange={setSelectedEmployeeId} />
            <div className="space-y-2">
              {(selectedEmployee?.advance_rows || []).length === 0 ? <Empty text="Belum ada riwayat kasbon." /> : selectedEmployee?.advance_rows.map((row) => (
                <div key={row.id} className="grid gap-2 rounded-2xl border border-[rgb(var(--btp-border))] p-4 sm:grid-cols-[1fr_auto]">
                  <div><p className="text-xs font-black text-[rgb(var(--btp-text))]">{dateLabel(row.transaction_date)} · {labelize(row.transaction_type)}</p><p className="mt-1 text-[10px] font-semibold text-[rgb(var(--btp-text-soft))]">{labelize(row.source_type)} · {row.notes || "-"}</p></div>
                  <p className={`text-sm font-black ${row.direction === "DEBIT" ? "text-rose-300" : "text-emerald-300"}`}>{row.direction === "DEBIT" ? "+" : "-"}{rupiah(row.amount)}</p>
                </div>
              ))}
            </div>
          </Panel>
        </section>
      ) : (
        <PayrollTab period={period} turnover={dashboard?.turnover || 0} saving={saving} onGenerate={generatePayroll} onUpdate={updatePayroll} onFinalize={finalizePayroll} onPay={payPayroll} />
      )}

      </LiveSettingsShell>

      {bulkMealOpen && (
        <div className="studio-final-portal forma-dialog-backdrop fixed inset-0 z-[95] flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm">
          <div className="bqfo-payroll-dialog bqfo-payroll-bulk-dialog w-full max-w-5xl overflow-hidden rounded-3xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] shadow-2xl">
            <div className="flex items-start justify-between gap-4 border-b border-[rgb(var(--btp-border))] px-5 py-4">
              <div>
                <p className="text-[10px] font-black uppercase tracking-[0.14em] text-amber-300">Backfill Data Lama</p>
                <h2 className="mt-1 text-lg font-black text-[rgb(var(--btp-text))]">Uang Makan Massal · {selectedEmployee?.name || "Karyawan"}</h2>
                <p className="mt-1 text-xs font-semibold text-[rgb(var(--btp-text-soft))]">Pilih banyak pengeluaran lama sekaligus. Isi hanya nominal yang memang milik karyawan ini; sisa transaksi tetap bisa dialokasikan ke karyawan lain.</p>
              </div>
              <button type="button" onClick={() => setBulkMealOpen(false)} className="flex size-9 items-center justify-center rounded-xl hover:bg-[rgb(var(--btp-surface-2))]"><X className="size-4" /></button>
            </div>

            <div className="grid gap-3 border-b border-[rgb(var(--btp-border))] p-4 sm:grid-cols-3">
              <Field label="Sumber Riwayat">
                <select value={bulkMealSource} onChange={(e) => setBulkMealSource(e.target.value as "LEGACY_CASH_ENTRY" | "LEGACY_FINANCIAL_ENTRY")} className="input">
                  <option value="LEGACY_CASH_ENTRY">Kas Laci lama</option>
                  <option value="LEGACY_FINANCIAL_ENTRY">Keuangan Usaha lama</option>
                </select>
              </Field>
              <Field label="Dari Tanggal"><input type="date" value={bulkMealStart} onChange={(e) => setBulkMealStart(e.target.value)} className="input" /></Field>
              <Field label="Sampai Tanggal"><input type="date" value={bulkMealEnd} onChange={(e) => setBulkMealEnd(e.target.value)} className="input" /></Field>
            </div>

            <div className="bqfo-payroll-dialog-body max-h-[56vh] overflow-auto p-4">
              {bulkLoading ? (
                <div className="h-40 animate-pulse rounded-2xl bg-white/[0.035]" />
              ) : bulkCandidates.length === 0 ? (
                <Empty text="Tidak ada transaksi lama yang masih dapat dialokasikan pada periode ini." />
              ) : (
                <div className="space-y-2">
                  {bulkCandidates.map((candidate) => {
                    const allocation = num(bulkAllocations[candidate.id]);
                    const selected = allocation > 0;
                    return (
                      <div key={`${candidate.source}-${candidate.id}`} className={`bqfo-payroll-candidate grid gap-3 rounded-2xl border p-3 md:grid-cols-[auto_minmax(0,1fr)_150px_150px] md:items-center ${selected ? "border-amber-400/30 bg-amber-500/[0.055]" : "border-[rgb(var(--btp-border))]"}`}>
                        <input
                          type="checkbox"
                          checked={selected}
                          onChange={(e) => setBulkAllocations((current) => ({
                            ...current,
                            [candidate.id]: e.target.checked
                              ? String(Math.max(Math.min(num(candidate.available_amount), num(selectedEmployee?.meal_rate)), 0))
                              : "",
                          }))}
                        />
                        <div className="min-w-0">
                          <p className="text-xs font-black text-[rgb(var(--btp-text))]">{dateLabel(candidate.date)} · {candidate.account_name}</p>
                          <p className="mt-1 truncate text-[10px] font-semibold text-[rgb(var(--btp-text-soft))]">{candidate.category} · {candidate.description || "Tanpa keterangan"}</p>
                        </div>
                        <div>
                          <p className="text-[9px] font-black uppercase tracking-[0.1em] text-[rgb(var(--btp-text-soft))]">Tersedia</p>
                          <p className="mt-1 text-xs font-black text-[rgb(var(--btp-text))]">{rupiah(candidate.available_amount)}</p>
                        </div>
                        <Field label="Alokasi Karyawan">
                          <input
                            inputMode="numeric"
                            value={bulkAllocations[candidate.id] || ""}
                            onChange={(e) => {
                              const digits = e.target.value.replace(/\D/g, "");
                              const capped = Math.min(num(digits), num(candidate.available_amount));
                              setBulkAllocations((current) => ({ ...current, [candidate.id]: digits ? String(capped) : "" }));
                            }}
                            placeholder="0"
                            className="input"
                          />
                        </Field>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[rgb(var(--btp-border))] px-5 py-4">
              <p className="text-xs font-semibold text-[rgb(var(--btp-text-soft))]">Total dipilih: <strong className="text-amber-300">{rupiah(Object.values(bulkAllocations).reduce((sum, value) => sum + num(value), 0))}</strong></p>
              <div className="flex gap-2"><button type="button" onClick={() => setBulkMealOpen(false)} className="secondary-button">Batal</button><button type="button" onClick={() => void submitBulkMealBackfill()} disabled={saving || bulkLoading} className="primary-button"><ListChecks className="size-4" /> Tautkan Semua Dipilih</button></div>
            </div>
          </div>
        </div>
      )}

      {employeeOpen && (
        <div className="studio-final-portal forma-dialog-backdrop live-payroll-drawer fixed inset-0 z-[90] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <div className="bqfo-payroll-dialog bqfo-payroll-employee-dialog w-full max-w-2xl overflow-hidden rounded-3xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] shadow-2xl">
            <div className="flex items-center justify-between border-b border-[rgb(var(--btp-border))] px-5 py-4">
              <div><p className="text-[10px] font-black uppercase tracking-[0.14em] text-violet-300">Profil Karyawan</p><h2 className="mt-1 text-lg font-black text-[rgb(var(--btp-text))]">{employeeForm.id ? "Edit Karyawan" : "Tambah Karyawan"}</h2></div>
              <button type="button" onClick={() => setEmployeeOpen(false)} className="flex size-9 items-center justify-center rounded-xl hover:bg-[rgb(var(--btp-surface-2))]"><X className="size-4" /></button>
            </div>
            <div className="bqfo-payroll-dialog-body grid max-h-[70vh] gap-3 overflow-auto p-5 sm:grid-cols-2">
              <Field label="Nama Karyawan"><input value={employeeForm.name} onChange={(e) => setEmployeeForm((v) => ({...v,name:e.target.value}))} className="input" /></Field>
              <Field label="Kode Karyawan"><input value={employeeForm.employee_code} onChange={(e) => setEmployeeForm((v) => ({...v,employee_code:e.target.value}))} placeholder="Otomatis bila kosong" className="input" /></Field>
              <Field label="Gaji Pokok"><input value={employeeForm.base_salary} onChange={(e) => setEmployeeForm((v) => ({...v,base_salary:e.target.value.replace(/\D/g,""),}))} className="input" /></Field>
              <Field label="Uang Makan Penuh / Hari"><input value={employeeForm.meal_rate} onChange={(e) => setEmployeeForm((v) => ({...v,meal_rate:e.target.value.replace(/\D/g,""),}))} className="input" /></Field>
              <Field label="Metode Uang Makan"><select value={employeeForm.meal_payment_mode} onChange={(e) => setEmployeeForm((v) => ({...v,meal_payment_mode:e.target.value as EmployeeForm["meal_payment_mode"]}))} className="input"><option value="DAILY">Dibayar harian</option><option value="ACCUMULATED">Dikumpulkan sampai gajian</option></select></Field>
              <Field label="Libur Tetap Dapat Uang Makan / Bulan"><input type="number" min="0" max="31" value={employeeForm.paid_leave_meal_days_per_month} onChange={(e) => setEmployeeForm((v) => ({...v,paid_leave_meal_days_per_month:e.target.value.replace(/\D/g,""),}))} placeholder="0" className="input" /></Field>
              <Field label="Komisi Omzet (%)"><input value={employeeForm.commission_rate} onChange={(e) => setEmployeeForm((v) => ({...v,commission_rate:e.target.value}))} className="input" /></Field>
              <Field label="Cicilan Kasbon Saat Gajian"><select value={employeeForm.advance_deduction_mode} onChange={(e) => setEmployeeForm((v) => ({...v,advance_deduction_mode:e.target.value as EmployeeForm["advance_deduction_mode"]}))} className="input"><option value="MANUAL">Tentukan manual tiap bulan</option><option value="FIXED_MONTHLY">Otomatis nominal tetap</option></select></Field>
              <Field label="Nominal Cicilan Kasbon / Bulan"><input value={employeeForm.advance_monthly_deduction} onChange={(e) => setEmployeeForm((v) => ({...v,advance_monthly_deduction:e.target.value.replace(/\D/g,""),}))} disabled={employeeForm.advance_deduction_mode !== "FIXED_MONTHLY"} placeholder="0" className="input disabled:opacity-40" /></Field>
              <Field label="Tanggal Mulai"><input type="date" value={employeeForm.start_date} onChange={(e) => setEmployeeForm((v) => ({...v,start_date:e.target.value}))} className="input" /></Field>
              <Field label="Status"><select value={employeeForm.is_active ? "ACTIVE" : "INACTIVE"} onChange={(e) => setEmployeeForm((v) => ({...v,is_active:e.target.value === "ACTIVE"}))} className="input"><option value="ACTIVE">Aktif</option><option value="INACTIVE">Nonaktif</option></select></Field>
              <div className="sm:col-span-2"><Field label="Catatan"><textarea value={employeeForm.notes} onChange={(e) => setEmployeeForm((v) => ({...v,notes:e.target.value}))} rows={3} className="textarea" /></Field></div>
            </div>
            <div className="flex justify-end gap-2 border-t border-[rgb(var(--btp-border))] px-5 py-4"><button type="button" onClick={() => setEmployeeOpen(false)} className="secondary-button">Batal</button><button type="button" onClick={() => void saveEmployee()} disabled={saving} className="primary-button"><Save className="size-4" /> Simpan</button></div>
          </div>
        </div>
      )}
    </main>
  );
}

function EmployeeTab({ employees, onCreate, onEdit }: { employees: Employee[]; onCreate: () => void; onEdit: (employee: Employee) => void }) {
  return (
    <section className="bqfo-payroll-panel rounded-3xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] p-5">
      <div className="flex items-center justify-between gap-3"><div><h2 className="text-base font-black text-[rgb(var(--btp-text))]">Daftar Karyawan</h2><p className="mt-1 text-xs font-semibold text-[rgb(var(--btp-text-soft))]">Tarif disimpan per karyawan dan menjadi snapshot saat payroll.</p></div><button type="button" onClick={onCreate} className="primary-button">+ Tambah Karyawan</button></div>
      <div className="bqfo-payroll-employees mt-4 grid gap-3 xl:grid-cols-2">
        {employees.length === 0 ? <Empty text="Belum ada karyawan." /> : employees.map((employee) => (
          <article key={employee.id} className="bqfo-payroll-employee-card rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.35)] p-4">
            <div className="flex items-start justify-between gap-3"><div><div className="flex flex-wrap items-center gap-2"><h3 className="text-sm font-black text-[rgb(var(--btp-text))]">{employee.name}</h3><span className={`rounded-full border px-2 py-0.5 text-[9px] font-black ${employee.is_active ? "border-emerald-400/20 bg-emerald-500/10 text-emerald-300" : "border-slate-400/20 bg-slate-500/10 text-slate-300"}`}>{employee.is_active ? "AKTIF" : "NONAKTIF"}</span></div><p className="mt-1 text-[10px] font-semibold text-[rgb(var(--btp-text-soft))]">{employee.employee_code} · mulai {dateLabel(employee.start_date)}</p></div><button type="button" onClick={() => onEdit(employee)} className="secondary-button h-8 px-3 text-[10px]">Edit</button></div>
            <div className="bqfo-payroll-mini-grid mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4"><Mini label="Gaji Pokok" value={rupiah(employee.base_salary)} /><Mini label="Uang Makan" value={rupiah(employee.meal_rate)} /><Mini label="Komisi" value={`${qty(num(employee.commission_rate) * 100)}%`} /><Mini label="Metode" value={employee.meal_payment_mode === "ACCUMULATED" ? "Dikumpulkan" : "Harian"} /></div>
            <div className="bqfo-payroll-mini-grid mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4"><Mini label="Saldo Uang Makan" value={rupiah(employee.summary.meal_balance)} /><Mini label="Libur + Uang Makan" value={`${Math.max(Math.floor(num(employee.paid_leave_meal_days_per_month)), 0)} hari/bulan`} /><Mini label="Kasbon Aktif" value={rupiah(employee.summary.advance_balance)} /><Mini label="Cicilan Kasbon" value={employee.advance_deduction_mode === "FIXED_MONTHLY" ? `${rupiah(employee.advance_monthly_deduction)}/bulan` : "Manual"} /></div>
          </article>
        ))}
      </div>
    </section>
  );
}

function PayrollTab({ period, turnover, saving, onGenerate, onUpdate, onFinalize, onPay }: {
  period: PayrollPeriod | null;
  turnover: number;
  saving: boolean;
  onGenerate: () => Promise<void>;
  onUpdate: (row: PayrollRow, changes: Partial<PayrollRow>) => Promise<void>;
  onFinalize: () => Promise<void>;
  onPay: (row: PayrollRow, splits: Array<{ source_type: string; amount: number }>) => Promise<void>;
}) {
  const [drafts, setDrafts] = useState<Record<number, {
    commissionTurnoverBase: string;
    advance: string;
    bonus: string;
    deduction: string;
    notes: string;
    cashDrawer: string;
    cashStorage: string;
    businessBank: string;
  }>>({});

  return (
    <section className="space-y-4">
      <div className="bqfo-payroll-panel rounded-3xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] p-5">
        <div className="flex flex-wrap items-center justify-between gap-4"><div><h2 className="text-base font-black text-[rgb(var(--btp-text))]">Payroll Bulanan</h2><p className="mt-1 text-xs font-semibold text-[rgb(var(--btp-text-soft))]">Omzet aktual hanya referensi Owner. Dasar omzet komisi diisi manual untuk setiap karyawan, lalu dikalikan persentase komisi profilnya.</p></div><div className="flex gap-2"><button type="button" onClick={() => void onGenerate()} disabled={saving || Boolean(period && period.status !== "DRAFT")} className="secondary-button">Hitung / Refresh Payroll</button>{period?.status === "DRAFT" && <button type="button" onClick={() => void onFinalize()} disabled={saving} className="primary-button">Finalisasi</button>}</div></div>
        <div className="mt-4 grid gap-3 sm:grid-cols-3"><Metric label="Omzet Aktual (Owner)" value={rupiah(period?.turnover_snapshot ?? turnover)} icon={<CircleDollarSign className="size-5" />} /><Metric label="Status" value={period ? labelize(period.status) : "Belum dibuat"} icon={<WalletCards className="size-5" />} /><Metric label="Total Dibayar" value={rupiah(period?.payrolls.filter((r) => r.status === "PAID").reduce((s,r)=>s+num(r.net_pay),0))} icon={<Banknote className="size-5" />} /></div>
      </div>
      {!period ? <section className="rounded-3xl border border-dashed border-[rgb(var(--btp-border))] p-10 text-center"><p className="text-sm font-black text-[rgb(var(--btp-text-muted))]">Payroll belum dihitung.</p></section> : period.payrolls.map((row) => {
        const draft = drafts[row.id] || {
          commissionTurnoverBase: String(num(row.commission_turnover_base)),
          advance: String(num(row.advance_deduction)),
          bonus: String(num(row.other_bonus)),
          deduction: String(num(row.other_deduction)),
          notes: row.notes || "",
          cashDrawer: "",
          cashStorage: "",
          businessBank: "",
        };
        return (
          <article key={row.id} className="bqfo-payroll-panel rounded-3xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] p-5">
            <div className="flex flex-wrap items-start justify-between gap-4"><div><h3 className="text-base font-black text-[rgb(var(--btp-text))]">{row.employee.name}</h3><p className="mt-1 text-xs font-semibold text-[rgb(var(--btp-text-soft))]">{qty(row.present_days)} hari kerja · Status {labelize(row.status)}</p></div><div className="text-right"><p className="text-[10px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">Gaji Bersih</p><p className="mt-1 text-2xl font-black text-emerald-300">{rupiah(row.net_pay)}</p></div></div>
            <div className="bqfo-payroll-mini-grid mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-6"><Mini label="Gaji Pokok" value={rupiah(row.base_salary_snapshot)} /><Mini label="Saldo Uang Makan Dibayar" value={rupiah(row.meal_due)} /><Mini label="Dasar Omzet Komisi" value={rupiah(row.commission_turnover_base)} /><Mini label={`Komisi ${qty(num(row.commission_rate_snapshot) * 100)}%`} value={rupiah(row.commission_final)} /><Mini label="Saldo Kasbon" value={rupiah(row.advance_balance_before)} /><Mini label="Biaya Gaji/Komisi" value={rupiah(row.payroll_expense_amount)} /></div>
            <div className="mt-3 rounded-xl border border-emerald-400/15 bg-emerald-500/[0.05] px-3 py-2.5 text-[10px] font-semibold leading-4 text-emerald-200/90">Uang makan sisa tetap ikut dibayarkan dalam gaji bersih, tetapi tidak masuk biaya payroll lagi karena sudah dibebankan per hari saat absensi. Potongan kasbon mengurangi gaji bersih dan saldo piutang karyawan, bukan profit.</div>
            {row.status === "DRAFT" ? (
              <div className="bqfo-payroll-draft mt-4 grid gap-3 border-t border-[rgb(var(--btp-border))] pt-4 md:grid-cols-2 xl:grid-cols-5">
                <Field label="Dasar Omzet Komisi"><input inputMode="numeric" value={draft.commissionTurnoverBase} onChange={(e) => setDrafts((v)=>({...v,[row.id]:{...draft,commissionTurnoverBase:e.target.value.replace(/\D/g,"")}}))} className="input" placeholder="Contoh: 190000000" /></Field>
                <Field label="Cicilan / Potongan Kasbon"><input value={draft.advance} onChange={(e) => setDrafts((v)=>({...v,[row.id]:{...draft,advance:e.target.value.replace(/\D/g,"")}}))} className="input" /></Field>
                <Field label="Bonus Lain"><input value={draft.bonus} onChange={(e) => setDrafts((v)=>({...v,[row.id]:{...draft,bonus:e.target.value.replace(/\D/g,"")}}))} className="input" /></Field>
                <Field label="Potongan Lain"><input value={draft.deduction} onChange={(e) => setDrafts((v)=>({...v,[row.id]:{...draft,deduction:e.target.value.replace(/\D/g,"")}}))} className="input" /></Field>
                <div className="flex items-end"><button type="button" disabled={saving} onClick={() => void onUpdate(row,{commission_turnover_base:num(draft.commissionTurnoverBase),advance_deduction:num(draft.advance),other_bonus:num(draft.bonus),other_deduction:num(draft.deduction),notes:draft.notes})} className="primary-button w-full"><Save className="size-4" /> Simpan</button></div>
                <div className="bqfo-payroll-draft-wide md:col-span-2 xl:col-span-5"><Field label="Catatan Payroll / Komisi"><input value={draft.notes} onChange={(e) => setDrafts((v)=>({...v,[row.id]:{...draft,notes:e.target.value}}))} className="input" placeholder="Opsional, misalnya catatan kinerja bulan ini" /></Field></div>
                <div className="bqfo-payroll-draft-wide md:col-span-2 xl:col-span-5 rounded-xl border border-violet-400/15 bg-violet-500/[0.05] px-3 py-2.5 text-[10px] font-semibold text-violet-200">Perkiraan komisi: {rupiah(Math.max(num(draft.commissionTurnoverBase) * num(row.commission_rate_snapshot) + num(row.commission_adjustment), 0))}. Omzet aktual toko tidak berubah oleh angka ini.{num(row.commission_adjustment) !== 0 ? ` Penyesuaian legacy ${rupiah(row.commission_adjustment)} masih ikut dihitung.` : ""}</div>
              </div>
            ) : row.status === "FINALIZED" ? (() => {
              const splitTotal =
                num(draft.cashDrawer) +
                num(draft.cashStorage) +
                num(draft.businessBank);
              const remaining = num(row.net_pay) - splitTotal;
              const isComplete = Math.abs(remaining) <= 0.01;
              const splits = [
                { source_type: "CASH_DRAWER", amount: num(draft.cashDrawer) },
                { source_type: "CASH_STORAGE", amount: num(draft.cashStorage) },
                { source_type: "BUSINESS_BANK", amount: num(draft.businessBank) },
              ].filter((split) => split.amount > 0);

              return (
                <div className="mt-4 space-y-3 border-t border-[rgb(var(--btp-border))] pt-4">
                  <div className="bqfo-payroll-splits grid gap-3 md:grid-cols-3">
                    <Field label="Kas Laci">
                      <input
                        inputMode="numeric"
                        value={draft.cashDrawer}
                        onChange={(e) => setDrafts((v) => ({
                          ...v,
                          [row.id]: { ...draft, cashDrawer: e.target.value.replace(/\D/g, "") },
                        }))}
                        className="input"
                        placeholder="0"
                      />
                    </Field>
                    <Field label="Kas Simpanan">
                      <input
                        inputMode="numeric"
                        value={draft.cashStorage}
                        onChange={(e) => setDrafts((v) => ({
                          ...v,
                          [row.id]: { ...draft, cashStorage: e.target.value.replace(/\D/g, "") },
                        }))}
                        className="input"
                        placeholder="0"
                      />
                    </Field>
                    <Field label="Transfer / Rekening Usaha">
                      <input
                        inputMode="numeric"
                        value={draft.businessBank}
                        onChange={(e) => setDrafts((v) => ({
                          ...v,
                          [row.id]: { ...draft, businessBank: e.target.value.replace(/\D/g, "") },
                        }))}
                        className="input"
                        placeholder="0"
                      />
                    </Field>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.45)] px-4 py-3">
                    <div className="text-xs font-semibold text-[rgb(var(--btp-text-soft))]">
                      Total split <strong className="text-[rgb(var(--btp-text))]">{rupiah(splitTotal)}</strong>
                      <span className="mx-2">·</span>
                      Sisa {
                        isComplete
                          ? <strong className="text-emerald-300">Rp0</strong>
                          : <strong className={remaining < 0 ? "text-rose-300" : "text-amber-300"}>{rupiah(remaining)}</strong>
                      }
                    </div>
                    <button
                      type="button"
                      onClick={() => void onPay(row, splits)}
                      disabled={saving || !isComplete}
                      className="primary-button"
                    >
                      <Banknote className="size-4" /> Bayar Gaji
                    </button>
                  </div>
                </div>
              );
            })() : (
              <div className="mt-4 rounded-xl border border-emerald-400/20 bg-emerald-500/[0.06] p-3 text-xs font-black text-emerald-300">
                <p>Payroll sudah dibayar.</p>
                {row.payment_splits && row.payment_splits.length > 0 && (
                  <div className="mt-2 space-y-1 text-[10px] font-semibold text-emerald-200/90">
                    {row.payment_splits.map((split) => (
                      <div key={split.id}>
                        {SOURCE_OPTIONS.find(([value]) => value === split.source_type)?.[1] || split.source_type}: {rupiah(split.amount)}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </article>
        );
      })}
    </section>
  );
}

function Panel({ title, icon, children }: { title: string; icon: React.ReactNode; children: React.ReactNode }) {
  return <section className="bqfo-payroll-panel space-y-4 rounded-3xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] p-5"><div className="flex items-center gap-2 text-[rgb(var(--btp-text))]">{icon}<h2 className="text-base font-black">{title}</h2></div>{children}</section>;
}

function EmployeePicker({ value, options, onChange }: { value: string; options: SearchableSelectOption[]; onChange: (value: string) => void }) {
  return <Field label="Karyawan"><SearchableSelect value={value} onChange={(next) => onChange(String(next || ""))} options={options} placeholder="Pilih karyawan" searchable /></Field>;
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="bqfo-payroll-field block"><span className="mb-1.5 block text-[10px] font-black uppercase tracking-[0.1em] text-[rgb(var(--btp-text-soft))]">{label}</span>{children}</label>;
}

function Metric({ label, value, icon }: { label: string; value: string; icon: React.ReactNode }) {
  return <div className="bqfo-payroll-metric rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.45)] p-4"><div className="flex items-center justify-between"><div><p className="text-[9px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">{label}</p><p className="mt-2 text-lg font-black text-[rgb(var(--btp-text))]">{value}</p></div><div className="text-violet-300">{icon}</div></div></div>;
}

function Mini({ label, value }: { label: string; value: string }) {
  return <div className="bqfo-payroll-mini rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] p-3"><p className="text-[8px] font-black uppercase tracking-[0.1em] text-[rgb(var(--btp-text-soft))]">{label}</p><p className="mt-1 text-xs font-black text-[rgb(var(--btp-text))]">{value}</p></div>;
}

function Empty({ text }: { text: string }) {
  return <div className="rounded-2xl border border-dashed border-[rgb(var(--btp-border))] p-6 text-center text-xs font-semibold text-[rgb(var(--btp-text-soft))]">{text}</div>;
}

function labelize(value?: string | null) {
  return String(value || "-").replace(/_/g, " ").toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase());
}
