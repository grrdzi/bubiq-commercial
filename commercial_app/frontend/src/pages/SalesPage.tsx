import "./studio-sales.css";
import StudioTransactionNav from "../components/StudioTransactionNav";
import { useEffect, useRef, useState } from "react";
import axios from "axios";
import {
  Search,
  Download,
  Eye,
  ChevronLeft,
  ChevronRight,
  CalendarDays,
} from "lucide-react";

import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";

import DatePicker from "react-datepicker";
import "react-datepicker/dist/react-datepicker.css";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import "./transactions-focus.css";
import api from "../api/api";
import { useRememberedListState, deserializeSalesDateRange } from "../hooks/useRememberedListState";
import { useToast } from "../components/ui/toast-context";

/*
 * SalesPage date range portal fix v11:
 * - Date Range backdrop and calendar are rendered through document.body.
 * - Global placement/layering is controlled by index.css.
 * - The transaction table can no longer cover or clip the calendar.
 * - Outside-click handling recognizes the portaled calendar.
 *
 * SalesPage date range table layer fix v10:
 * - Top transaction summary panel is layered above the table panel.
 * - Date Range calendar is no longer covered by Data Transaksi table section.
 *
 * SalesPage date range TS fix v9:
 * - Removed DatePicker modifier prop because current react-datepicker uses Floating UI middleware typing.
 * - Date Range visual positioning remains controlled by CSS and popperPlacement.
 *
 * SalesPage date range popper fix v8:
 * - Date picker calendar is kept inside the Date Range panel.
 * - Calendar no longer covers the input text.
 * - Date Range dropdown is layered above summary/cards.
 *
 * SalesPage manual theme cleanup v1:
 * - Transaction list, filters, dropdowns, table, and action buttons use theme-aware surfaces.
 * - Page dropdowns stay below MainLayout dropdown but above page content.
 * - Semantic status colors remain readable in light/dark.
 */

type Sale = {
  id: number;
  invoice_number: string;
  customer_name: string;
  payment_method: string;
  payment_status: string;
  final_payment_status: string;
  total_amount: number;
  paid_amount: number;
  remaining_amount: number;
  change_amount: number;
  created_at: string;
  item_count: number;
  has_exchange: boolean;
};

type PagedSaleResponse = {
  page: number;
  page_size: number;
  total_count: number;
  summary: {
    total_amount: number;
    total_paid: number;
    total_balance: number;
  };
  sales: Sale[];
};

const filters = ["All", "Sales", "Returns", "Exchanges", "Debt"];
const studioFilterLabels: Record<string,string> = {All:"Semua",Sales:"Penjualan",Returns:"Retur",Exchanges:"Exchange",Debt:"Piutang"};

function cn(...classes: Array<string | false | null | undefined>) {
  return classes.filter(Boolean).join(" ");
}

function formatRupiah(value: number) {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(value || 0);
}

function formatDateRange(value: Date | string | null) {
  if (!value) return "-";

  return new Date(value).toLocaleDateString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function formatDate(value: string) {
  if (!value) return "-";

  return new Date(value).toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function isVoidStatus(status?: string | null) {
  return ["VOID", "CANCELLED"].includes(
    String(status || "").trim().toUpperCase(),
  );
}

function getTypeLabel(sale: Sale) {
  if (
    sale.payment_status === "RETURNED" ||
    sale.payment_status === "PARTIAL_RETURN"
  ) {
    return "Return";
  }

  if (sale.has_exchange) return "Exchange";
  return "Sale";
}

function getTypeClass(sale: Sale) {
  const type = getTypeLabel(sale);

  if (type === "Return") return "text-sky-400";
  if (type === "Exchange") return "text-amber-400";
  return "text-[rgb(var(--btp-text))]";
}


function getSaleProductItemCount(sale: Sale) {
  return sale.item_count;
}

function getStatusBadge(status: string) {
  const normalized = status?.toUpperCase();

  if (normalized === "PAID") {
    return (
      <span className="rounded-full border border-emerald-500/30 bg-emerald-500/15 inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-semibold text-emerald-400">
        Lunas
      </span>
    );
  }

  if (normalized === "PARTIAL" || normalized === "DP") {
    return (
      <span className="rounded-full border border-amber-500/30 bg-amber-500/15 inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-semibold text-amber-400">
        Sebagian
      </span>
    );
  }

  if (normalized === "DEBT") {
    return (
      <span className="rounded-full border border-red-500/30 bg-red-500/15 inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-semibold text-red-400">
        Piutang
      </span>
    );
  }

  if (normalized === "RETURNED") {
    return (
      <span className="rounded-full border border-sky-500/30 bg-sky-500/15 inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-semibold text-sky-400">
        Diretur
      </span>
    );
  }

  if (normalized === "PARTIAL_RETURN") {
    return (
      <span className="rounded-full border border-orange-500/30 bg-orange-500/15 inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-semibold text-orange-400">
        Retur sebagian
      </span>
    );
  }

  if (normalized === "VOID" || normalized === "CANCELLED") {
    return (
      <span className="rounded-full border border-slate-500/30 bg-slate-500/15 inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-semibold text-[rgb(var(--btp-text-muted))]">
        {normalized}
      </span>
    );
  }

  return (
    <span className="rounded-full border border-slate-600 bg-slate-800 inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-semibold text-[rgb(var(--btp-text-muted))]">
      {status || "-"}
    </span>
  );
}

/*
 * SalesPage normal summary cards redesign v3:
 * Ringkasan transaksi memakai 4 card biasa yang setara,
 * bukan kombinasi card besar + mini card.
 */
export default function SalesPage() {
  const toast = useToast();
  const navigate = useNavigate();

  const [dateRange, setDateRange] = useRememberedListState<[Date | null, Date | null]>(
    "sales:date-range", [null, null], deserializeSalesDateRange,
  );

  const dateFilterRef = useRef<HTMLDivElement>(null);
  const dateModalRef = useRef<HTMLDivElement>(null);
  const [showDateFilter, setShowDateFilter] = useState(false);
  const [draftDateRange, setDraftDateRange] = useState<[Date | null, Date | null]>([
    null,
    null,
  ]);
  const [startDate, endDate] = dateRange;
  const [draftStartDate, draftEndDate] = draftDateRange;

  const [search, setSearch] = useRememberedListState("sales:search", "");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [activeFilter, setActiveFilter] = useRememberedListState("sales:type", "All");
  const [currentPage, setCurrentPage] = useRememberedListState("sales:page", 1);
  useEffect(() => {
    if (activeFilter === "Markup") {
      setActiveFilter("All");
      setCurrentPage(1);
    }
  }, [activeFilter, setActiveFilter, setCurrentPage]);
  const [exporting, setExporting] = useState(false);
  const [pageResult, setPageResult] = useState<{
    key: string;
    response?: PagedSaleResponse;
    error?: string;
  } | null>(null);

  const rowsPerPage = 10;

  useEffect(() => {
    const timeout = window.setTimeout(() => setDebouncedSearch(search.trim()), 350);
    return () => window.clearTimeout(timeout);
  }, [search]);

  function localDateKey(value: Date | null): string | undefined {
    if (!value) return undefined;
    return [value.getFullYear(),
      String(value.getMonth() + 1).padStart(2, "0"),
      String(value.getDate()).padStart(2, "0")].join("-");
  }

  // Key is stable for unchanged filters; stale responses never populate a new filter.
  const queryKey = JSON.stringify({
    page: currentPage,
    page_size: rowsPerPage,
    search: debouncedSearch,
    type: activeFilter,
    date_start: localDateKey(startDate),
    date_end: localDateKey(endDate),
  });

  useEffect(() => {
    const controller = new AbortController();
    const params = JSON.parse(queryKey) as Record<string, string | number>;
    api.get<PagedSaleResponse>("/sales/paged", {
      params,
      signal: controller.signal,
    }).then(({ data }) => {
      if (!controller.signal.aborted) {
        setPageResult({ key: queryKey, response: data });
      }
    }).catch((error: unknown) => {
      if (controller.signal.aborted || axios.isCancel(error)) return;
      const message = axios.isAxiosError(error)
        ? String(error.response?.data?.message || "Gagal mengambil transaksi")
        : "Gagal mengambil transaksi";
      setPageResult({ key: queryKey, error: message });
      toast.error("Gagal mengambil transaksi", message);
    });
    return () => controller.abort();
  }, [queryKey, toast]);

  const activeResult = pageResult?.key === queryKey ? pageResult : null;
  const loading = activeResult === null;
  const paginatedSales = activeResult?.response?.sales || [];
  const totalCount = activeResult?.response?.total_count || 0;
  const totalAmount = activeResult?.response?.summary.total_amount || 0;
  const totalPaid = activeResult?.response?.summary.total_paid || 0;
  const totalBalance = activeResult?.response?.summary.total_balance || 0;
  const totalPages = Math.max(1, Math.ceil(totalCount / rowsPerPage));

  useEffect(() => {
    function handleClickOutside(
      event: MouseEvent | TouchEvent
    ) {
      const target = event.target as Node;
      const clickedDateTrigger = dateFilterRef.current?.contains(target) ?? false;
      const clickedDateModal = dateModalRef.current?.contains(target) ?? false;

      if (!clickedDateTrigger && !clickedDateModal) {
        setShowDateFilter(false);
      }
    }

    document.addEventListener(
      "mousedown",
      handleClickOutside
    );

    document.addEventListener(
      "touchstart",
      handleClickOutside
    );

    return () => {
      document.removeEventListener(
        "mousedown",
        handleClickOutside
      );

      document.removeEventListener(
        "touchstart",
        handleClickOutside
      );
    };
  }, []);

  const handleExportPdf = async () => {
    if (exporting || loading) return;
    setExporting(true);
    try {
      // Export is explicit: load compact rows in batches, not on page opening.
      // The PDF continues to represent ALL rows matching active filters.
      const filteredSales: Sale[] = [];
      const exportParams = {
        ...JSON.parse(queryKey) as Record<string, string | number>,
        page: 1,
        page_size: 250,
      };
      let exportPage = 1;
      let expectedCount: number | null = null;
      do {
        const { data } = await api.get<PagedSaleResponse>("/sales/paged", {
          params: { ...exportParams, page: exportPage },
        });
        if (expectedCount === null) expectedCount = data.total_count;
        filteredSales.push(...data.sales);
        if (data.sales.length === 0) break;
        exportPage += 1;
      } while (filteredSales.length < (expectedCount ?? 0));

      // PDF totals are derived from the same rows printed in the report.
      const totalCount = filteredSales.length;
      const totalAmount = filteredSales.reduce((sum, sale) => sum + sale.total_amount, 0);
      const totalPaid = filteredSales.reduce((sum, sale) => sum + sale.paid_amount, 0);
      const totalBalance = filteredSales.reduce((sum, sale) => sum + sale.remaining_amount, 0);

    const doc = new jsPDF("landscape", "mm", "a4");

    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();

    const safeText = (value: string | number | null | undefined) =>
      String(value ?? "-").replace(/\u00A0/g, " ");

    const safeRupiah = (value: number) =>
      safeText(formatRupiah(Number(value || 0)));

    const generatedAt = new Date().toLocaleString("id-ID", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });

    const dateRangeText =
      startDate && endDate
        ? `${formatDateRange(startDate)} - ${formatDateRange(endDate)}`
        : "Semua tanggal";

    const filterText = activeFilter === "All" ? "Semua transaksi" : activeFilter;
    const searchText = search.trim() ? search.trim() : "-";
    const totalItems = filteredSales.reduce(
      (sum, sale) => sum + getSaleProductItemCount(sale),
      0,
    );

    const left = 12;
    const right = pageWidth - 12;

    doc.setProperties({
      title: "Laporan Transaksi Penjualan",
      subject: "Export data transaksi penjualan",
      author: "Bubiq",
      creator: "Bubiq POS",
    });

    // Header
    doc.setFillColor(21, 18, 38);
    doc.rect(0, 0, pageWidth, 32, "F");

    doc.setFillColor(124, 92, 255);
    doc.rect(0, 0, 4, 32, "F");

    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(17);
    doc.text("Laporan Transaksi Penjualan", left, 13);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(207, 213, 225);
    doc.text(
      `Periode: ${dateRangeText}  |  Filter: ${filterText}  |  Search: ${searchText}`,
      left,
      19,
    );
    doc.text(`Generated: ${generatedAt}`, left, 24.5);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(13);
    doc.setTextColor(180, 156, 255);
    doc.text("Bubiq", right, 13, { align: "right" });

    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(207, 213, 225);
    doc.text("POS - Inventory - Finance", right, 19, { align: "right" });

    // Summary cards
    const cardY = 39;
    const cardGap = 4;
    const cardWidth = (pageWidth - 24 - cardGap * 3) / 4;
    const cardHeight = 21;

    const summaryCards = [
      {
        label: "TOTAL INVOICE",
        value: safeRupiah(totalAmount),
        note: `${totalCount} transaksi`,
        tone: [124, 92, 255],
      },
      {
        label: "TOTAL TERBAYAR",
        value: safeRupiah(totalPaid),
        note: "Pembayaran masuk",
        tone: [16, 185, 129],
      },
      {
        label: "SISA PIUTANG",
        value: safeRupiah(totalBalance),
        note: "Belum lunas",
        tone: [244, 63, 94],
      },
      {
        label: "TOTAL ITEM",
        value: String(totalItems),
        note: "Baris produk terjual",
        tone: [14, 165, 233],
      },
    ];

    summaryCards.forEach((card, index) => {
      const x = left + index * (cardWidth + cardGap);

      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(226, 232, 240);
      doc.roundedRect(x, cardY, cardWidth, cardHeight, 3, 3, "FD");

      doc.setFillColor(card.tone[0], card.tone[1], card.tone[2]);
      doc.roundedRect(x, cardY, 2.4, cardHeight, 1.2, 1.2, "F");

      doc.setFont("helvetica", "bold");
      doc.setFontSize(7.2);
      doc.setTextColor(100, 116, 139);
      doc.text(card.label, x + 5, cardY + 6.2);

      doc.setFontSize(12);
      doc.setTextColor(card.tone[0], card.tone[1], card.tone[2]);
      doc.text(card.value, x + 5, cardY + 13.1, {
        maxWidth: cardWidth - 9,
      });

      doc.setFont("helvetica", "normal");
      doc.setFontSize(7.2);
      doc.setTextColor(100, 116, 139);
      doc.text(card.note, x + 5, cardY + 18.1, {
        maxWidth: cardWidth - 9,
      });
    });

    const tableBody = filteredSales.map((sale, index) => [
      String(index + 1),
      safeText(sale.invoice_number),
      safeText(sale.customer_name),
      safeText(formatDate(sale.created_at)),
      String(getSaleProductItemCount(sale)),
      safeRupiah(sale.total_amount),
      safeRupiah(sale.paid_amount),
      sale.remaining_amount > 0 ? safeRupiah(sale.remaining_amount) : "-",
      safeText(sale.payment_method),
      `${safeText(sale.final_payment_status)} / ${getTypeLabel(sale)}`,
    ]);

    autoTable(doc, {
      startY: cardY + cardHeight + 8,
      head: [[
        "No",
        "Invoice",
        "Customer",
        "Tanggal",
        "Item",
        "Total",
        "Terbayar",
        "Sisa",
        "Metode",
        "Status / Tipe",
      ]],
      body: tableBody,
      margin: {
        left,
        right: 12,
        top: 14,
        bottom: 14,
      },
      styles: {
        font: "helvetica",
        fontSize: 7.4,
        cellPadding: {
          top: 2.4,
          right: 2.2,
          bottom: 2.4,
          left: 2.2,
        },
        lineColor: [226, 232, 240],
        lineWidth: 0.15,
        textColor: [30, 41, 59],
        overflow: "linebreak",
        valign: "middle",
      },
      headStyles: {
        fillColor: [21, 18, 38],
        textColor: [255, 255, 255],
        fontStyle: "bold",
        halign: "center",
        fontSize: 7.2,
      },
      alternateRowStyles: {
        fillColor: [248, 250, 252],
      },
      columnStyles: {
        0: { cellWidth: 9, halign: "center" },
        1: { cellWidth: 31, fontStyle: "bold", textColor: [91, 73, 214] },
        2: { cellWidth: 39 },
        3: { cellWidth: 31 },
        4: { cellWidth: 12, halign: "center" },
        5: { cellWidth: 28, halign: "right", fontStyle: "bold" },
        6: { cellWidth: 28, halign: "right", textColor: [5, 150, 105] },
        7: { cellWidth: 27, halign: "right", textColor: [225, 29, 72] },
        8: { cellWidth: 27 },
        9: { cellWidth: 33, halign: "center" },
      },
      didParseCell: (data) => {
        if (data.section !== "body") return;

        if (data.column.index === 9) {
          const value = String(data.cell.raw || "").toUpperCase();

          if (value.includes("PAID")) {
            data.cell.styles.textColor = [5, 150, 105];
            data.cell.styles.fontStyle = "bold";
          }

          if (
            value.includes("DEBT") ||
            value.includes("PARTIAL") ||
            value.includes("DP")
          ) {
            data.cell.styles.textColor = [217, 119, 6];
            data.cell.styles.fontStyle = "bold";
          }

          if (
            value.includes("RETURN") ||
            value.includes("VOID") ||
            value.includes("CANCEL")
          ) {
            data.cell.styles.textColor = [225, 29, 72];
            data.cell.styles.fontStyle = "bold";
          }

          if (value.includes("EXCHANGE")) {
            data.cell.styles.textColor = [14, 116, 144];
            data.cell.styles.fontStyle = "bold";
          }

        }
      },
      didDrawPage: () => {
        const currentPage = doc.getCurrentPageInfo().pageNumber;

        doc.setDrawColor(226, 232, 240);
        doc.line(left, pageHeight - 10, right, pageHeight - 10);

        doc.setFont("helvetica", "normal");
        doc.setFontSize(7.5);
        doc.setTextColor(100, 116, 139);
        doc.text(
          "Bubiq - Laporan Transaksi Penjualan",
          left,
          pageHeight - 5.5,
        );
        doc.text(
          `Halaman ${currentPage}`,
          right,
          pageHeight - 5.5,
          { align: "right" },
        );
      },
    });

    const fileDate = new Date().toISOString().slice(0, 10);
    doc.save(`laporan-transaksi-penjualan-${fileDate}.pdf`);
    } catch (error) {
      const message = axios.isAxiosError(error)
        ? String(error.response?.data?.message || "Gagal mengambil data PDF")
        : "Gagal membuat laporan PDF";
      toast.error("Gagal ekspor transaksi", message);
    } finally {
      setExporting(false);
    }
  };

  return (
    <main className="studio-sales sales-page-shell bqf-transactions bqf-sales-page btp-page btp-page-scroll space-y-3 text-[rgb(var(--btp-text))]">
      <StudioTransactionNav />
      <style>{`
        .sales-no-x-table {
          min-width: 0 !important;
        }

        /*
         * Keep normal SalesPage panels below MainLayout's responsive sidebar.
         * The Date Range overlay is fixed and has its own modal z-index, so the
         * page panel itself must not create a high stacking layer.
         */
        .sales-top-panel {
          position: relative !important;
          z-index: 0 !important;
          overflow: visible !important;
        }

        .sales-table-panel {
          position: relative !important;
          z-index: 0 !important;
        }

        .sales-date-filter-panel {
          background: rgb(var(--btp-surface)) !important;
          backdrop-filter: none !important;
        }


        .sales-datepicker-calendar,
        .sales-datepicker-report-style.react-datepicker {
          width: 100% !important;
          background: transparent !important;
          color: rgb(var(--btp-text)) !important;
          border: 0 !important;
          box-shadow: none !important;
          overflow: hidden !important;
          font-family: inherit !important;
        }

        .sales-datepicker-report-style .react-datepicker__month-container {
          width: 50% !important;
          float: left !important;
          background: transparent !important;
        }

        .sales-datepicker-report-style .react-datepicker__header {
          background: transparent !important;
          border-bottom: 0 !important;
          padding-top: 0.5rem !important;
        }

        .sales-datepicker-report-style .react-datepicker__current-month {
          color: rgb(var(--btp-text)) !important;
          font-size: 0.9rem !important;
          font-weight: 900 !important;
          margin-bottom: 0.85rem !important;
        }

        .sales-datepicker-report-style .react-datepicker__day-names,
        .sales-datepicker-report-style .react-datepicker__week {
          display: grid !important;
          grid-template-columns: repeat(7, minmax(0, 1fr)) !important;
          gap: 0.2rem !important;
          padding-inline: 0.35rem !important;
        }

        .sales-datepicker-report-style .react-datepicker__day-name,
        .sales-datepicker-report-style .react-datepicker__day {
          width: 100% !important;
          height: 1.95rem !important;
          line-height: 1.95rem !important;
          margin: 0 !important;
          border-radius: 999px !important;
          color: rgb(var(--btp-text)) !important;
          font-size: 0.72rem !important;
          font-weight: 800 !important;
        }

        .sales-datepicker-report-style .react-datepicker__day-name {
          color: rgb(var(--btp-text-soft)) !important;
          font-size: 0.62rem !important;
          font-weight: 900 !important;
        }

        .sales-datepicker-report-style .react-datepicker__day:hover {
          background: rgb(var(--btp-primary-soft)) !important;
        }

        .sales-datepicker-report-style .react-datepicker__day--outside-month {
          color: rgb(var(--btp-text-soft)) !important;
          opacity: 0.42;
        }

        .sales-datepicker-report-style .react-datepicker__day--disabled {
          color: rgb(var(--btp-text-soft)) !important;
          opacity: 0.32;
        }

        .sales-datepicker-report-style .react-datepicker__day--selected,
        .sales-datepicker-report-style .react-datepicker__day--keyboard-selected,
        .sales-datepicker-report-style .react-datepicker__day--in-range,
        .sales-datepicker-report-style .react-datepicker__day--in-selecting-range {
          background: rgb(var(--btp-primary)) !important;
          color: rgb(var(--btp-primary-foreground)) !important;
        }

        .sales-datepicker-report-style .react-datepicker__day--range-start,
        .sales-datepicker-report-style .react-datepicker__day--range-end {
          box-shadow: 0 0 0 1px rgba(255,255,255,0.14) inset !important;
        }

        .sales-datepicker-report-style .react-datepicker__navigation {
          top: 0.95rem !important;
        }

        .sales-datepicker-report-style .react-datepicker__navigation--previous {
          left: 0.95rem !important;
        }

        .sales-datepicker-report-style .react-datepicker__navigation--next {
          right: 0.95rem !important;
        }

        @media (max-width: 520px) {
          .sales-datepicker-report-style .react-datepicker__month-container {
            width: 100% !important;
          }

          .sales-datepicker-report-style .react-datepicker__month-container + .react-datepicker__month-container {
            display: none !important;
          }
        }
      `}</style>
      <div className="sales-top-panel bqf-transaction-top btp-panel relative z-0 overflow-visible">
        <div className="btp-panel-header bqf-transaction-hero flex-col items-stretch gap-3 xl:flex-row xl:items-center xl:justify-between">
          <div className="min-w-0">
            <h1 className="bubiq-display studio-sales-title">Riwayat Transaksi</h1>
            <p className="studio-sales-muted">{activeResult?.response ? `${totalCount} transaksi sesuai filter` : loading ? "Memuat transaksi…" : "Ringkasan belum tersedia"}</p>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center xl:justify-end">
            <div ref={dateFilterRef} className="sales-date-filter-root relative">
              <button
                type="button"
                onClick={() => {
                  setDraftDateRange(dateRange);
                  setShowDateFilter((prev) => !prev);
                }}
                className="btp-btn btp-btn-muted w-full sm:w-auto"
              >
                <CalendarDays className="size-4" />
                {startDate && endDate
                  ? `${formatDateRange(startDate)} - ${formatDateRange(endDate)}`
                  : "Rentang tanggal"}
              </button>

              {showDateFilter &&
                typeof document !== "undefined" &&
                createPortal(
                  <>
                    <button
                      type="button"
                      aria-label="Tutup date range"
                      className="sales-date-filter-backdrop cursor-default"
                      onClick={() => {
                        setDraftDateRange(dateRange);
                        setShowDateFilter(false);
                      }}
                    />

                    <div
                      ref={dateModalRef}
                      role="dialog"
                      aria-modal="true"
                      aria-label="Pilih rentang tanggal transaksi"
                      className="sales-date-filter-modal animate-[dropdownIn_0.18s_ease-out] rounded-2xl p-3"
                    >
                      <DatePicker
                        selectsRange
                        startDate={draftStartDate}
                        endDate={draftEndDate}
                        onChange={(update) => {
                          setDraftDateRange(update as [Date | null, Date | null]);
                        }}
                        inline
                        monthsShown={2}
                        calendarClassName="btp-datepicker sales-datepicker-calendar sales-datepicker-report-style"
                      />

                      <div className="mt-3 flex items-center justify-end gap-2 border-t border-[rgb(var(--btp-border))] pt-3">
                        <button
                          type="button"
                          onClick={() => {
                            setDraftDateRange(dateRange);
                            setShowDateFilter(false);
                          }}
                          className="btp-btn btp-btn-muted min-w-24"
                        >
                          Batal
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setDateRange(draftDateRange);
                            setCurrentPage(1);
                            setShowDateFilter(false);
                          }}
                          className="btp-btn btp-btn-primary min-w-28"
                        >
                          Terapkan
                        </button>
                      </div>
                    </div>
                  </>,
                  document.body,
                )}
            </div>

            <button
              type="button"
              onClick={() => { void handleExportPdf(); }}
              disabled={exporting || loading || !!activeResult?.error}
              className="btp-btn btp-btn-muted studio-sales-primary"
            >
              <Download className="size-4" />
              {exporting ? "Mengunduh data..." : "Ekspor PDF"}
            </button>
          </div>
        </div>

        </div>
      <div className="live-sales-metric-strip">
          <section className="studio-sales-kpis" aria-label="Ringkasan transaksi penjualan">
            {[
              {label:"Total invoice",value:formatRupiah(totalAmount),note:"Sesuai filter aktif"},
              {label:"Terbayar",value:formatRupiah(totalPaid),note:"Pembayaran diterima"},
              {label:"Sisa piutang",value:formatRupiah(totalBalance),note:"Belum dilunasi"},
              {label:"Jumlah transaksi",value:String(totalCount),note:`${paginatedSales.length} pada halaman ini`},
            ].map(metric => <article key={metric.label} className="studio-sales-kpi bubiq-card"><span>{metric.label}</span><strong className="bubiq-mono">{activeResult?.response ? metric.value : "—"}</strong><small>{activeResult?.response ? metric.note : loading ? "Memuat…" : "Data belum tersedia"}</small></article>)}
          </section>
      </div>

      <div className="sales-table-panel bqf-transaction-list btp-panel relative z-[1] min-w-0 overflow-hidden">
        <div className="border-b border-[rgb(var(--btp-border))] p-3 sm:p-4">
          <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
            <div className="studio-sales-filters flex flex-wrap items-center gap-3 w-full">
              <div className="studio-sales-search relative">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-[rgb(var(--btp-text-soft))]" />
                <input
                  aria-label="Cari transaksi"
                  className="btp-input bqf-transaction-search !pl-11 pr-3"
                  placeholder="Cari invoice / customer / metode..."
                  value={search}
                  onChange={(event) => {
                    setSearch(event.target.value);
                    setCurrentPage(1);
                  }}
                />
              </div>

              <div className="studio-sales-filter-pills btp-filter-row bqf-transaction-filters">
                {filters.map((filter) => {
                  const active = activeFilter === filter;

                  return (
                    <button
                      key={filter}
                      type="button"
                      onClick={() => {
                        setActiveFilter(filter);
                        setCurrentPage(1);
                      }}
                      aria-pressed={active}
                      className={cn(
                        "btp-filter-pill",
                        active && "btp-filter-pill-active",
                      )}
                    >
                      {studioFilterLabels[filter] || filter}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        <div className="studio-sales-desktop">
          <div className="overflow-hidden">
            <table className="btp-table sales-no-x-table bqf-transaction-table w-full table-fixed">
              <colgroup>
                <col className="w-[22%]" />
                <col className="w-[16%]" />
                <col className="w-[15%]" />
                <col className="w-[11%]" />
                <col className="w-[12%]" />
                <col className="w-[17%]" />
                <col className="w-[7%]" />
              </colgroup>

              <thead>
                <tr>
                  <th style={{ textAlign: "left" }}>Invoice</th>
                  <th style={{ textAlign: "left" }}>Pelanggan</th>
                  <th style={{ textAlign: "right" }}>Total</th>
                  <th style={{ textAlign: "right" }}>Sisa</th>
                  <th style={{ textAlign: "left" }}>Metode</th>
                  <th style={{ textAlign: "center" }}>Status</th>
                  <th style={{ textAlign: "center" }}>Detail</th>
                </tr>
              </thead>

              <tbody>
                {loading ? (
                  <tr><td colSpan={7} className="py-10 text-center">Memuat transaksi...</td></tr>
                ) : activeResult?.error ? (
                  <tr><td colSpan={7} className="py-10 text-center text-rose-400">{activeResult.error}</td></tr>
                ) : paginatedSales.length === 0 ? (
                  <tr>
                    <td
                      colSpan={7}
                      className="px-5 py-12 text-center text-sm font-semibold text-[rgb(var(--btp-text-soft))]"
                    >
                      Belum ada transaksi.
                    </td>
                  </tr>
                ) : (
                  paginatedSales.map((sale, index) => (
                    <tr
                      key={sale.id}
                      onClick={() => navigate(`/sales/${sale.id}`)}
                      className="cursor-pointer animate-[fadeIn_0.25s_ease_forwards]"
                      style={{ animationDelay: `${index * 24}ms` }}
                    >
                      <td>
                        <span className="number-display block truncate text-xs font-black text-[rgb(var(--btp-primary))]">
                          {sale.invoice_number}
                        </span>

                        <div className="mt-1 flex min-w-0 items-center gap-2">
                          <span className={cn("shrink-0 text-[10px] font-black", getTypeClass(sale))}>
                            {getTypeLabel(sale)}
                          </span>
                          <span className="h-1 w-1 shrink-0 rounded-full bg-slate-700" />
                          <span className="truncate text-[10px] font-semibold text-[rgb(var(--btp-text-soft))]">
                            {formatDate(sale.created_at)}
                          </span>
                        </div>
                      </td>

                      <td>
                        <p className="truncate text-xs font-black text-[rgb(var(--btp-text))]">
                          {sale.customer_name}
                        </p>
                        <p className="mt-0.5 truncate text-[10px] font-semibold text-[rgb(var(--btp-text-soft))]">
                          {getSaleProductItemCount(sale)} items
                        </p>
                      </td>

                      <td style={{ textAlign: "right" }}>
                        <span className="number-display block truncate text-xs font-black text-[rgb(var(--btp-text))]">
                          {formatRupiah(sale.total_amount)}
                        </span>
                        <span
                          className={cn(
                            "number-display mt-0.5 block truncate text-[10px] font-black",
                            isVoidStatus(sale.payment_status)
                              ? "text-[rgb(var(--btp-text-soft))]"
                              : "text-emerald-300",
                          )}
                        >
                          {isVoidStatus(sale.payment_status)
                            ? "Paid -"
                            : `Paid ${formatRupiah(sale.paid_amount)}`}
                        </span>
                      </td>

                      <td style={{ textAlign: "right" }}>
                        <span
                          className={cn(
                            "number-display block truncate text-xs font-black",
                            sale.remaining_amount > 0 ? "text-rose-300" : "text-[rgb(var(--btp-text-soft))]",
                          )}
                        >
                          {sale.remaining_amount > 0
                            ? formatRupiah(sale.remaining_amount)
                            : "—"}
                        </span>
                      </td>

                      <td>
                        <span className="block truncate text-[11px] font-black text-[rgb(var(--btp-text-muted))]">
                          {sale.payment_method}
                        </span>
                      </td>

                      <td style={{ textAlign: "center" }}>
                        <div className="flex justify-center">
                          {getStatusBadge(sale.final_payment_status)}
                        </div>
                      </td>

                      <td style={{ textAlign: "center" }}>
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation();
                            navigate(`/sales/${sale.id}`);
                          }}
                          className="live-sales-detail-link inline-flex min-h-9 cursor-pointer items-center justify-center gap-1 rounded-lg px-2 text-[rgb(var(--btp-text-muted))] transition hover:bg-white/[0.055] hover:text-[rgb(var(--btp-text))]"
                          aria-label={`Lihat detail ${sale.invoice_number}`}
                          title="Lihat detail"
                        >
                          <Eye className="size-4" aria-hidden="true" />
                          <span>Detail</span>
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="studio-sales-mobile grid gap-2.5 p-3">
          {loading ? (
            <div className="py-10 text-center">Memuat transaksi...</div>
          ) : activeResult?.error ? (
            <div className="py-10 text-center text-rose-400">{activeResult.error}</div>
          ) : paginatedSales.length === 0 ? (
            <div className="flex min-h-[220px] items-center justify-center rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.58)] px-4 text-center text-sm font-semibold text-[rgb(var(--btp-text-soft))]">
              Belum ada transaksi.
            </div>
          ) : (
            paginatedSales.map((sale, index) => (
              <button
                key={sale.id}
                type="button"
                onClick={() => navigate(`/sales/${sale.id}`)}
                className="btp-list-item btp-card-hover"
                style={{ animationDelay: `${index * 24}ms` }}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="number-display truncate text-sm font-black text-[rgb(var(--btp-primary))]">
                      {sale.invoice_number}
                    </p>
                    <p className="mt-1 truncate text-xs font-black text-[rgb(var(--btp-text))]">
                      {sale.customer_name}
                    </p>
                    <p className="mt-1 text-[10px] font-semibold text-[rgb(var(--btp-text-soft))]">
                      {formatDate(sale.created_at)} · {sale.payment_method}
                    </p>
                  </div>

                  <div className="shrink-0 text-right">
                    {getStatusBadge(sale.final_payment_status)}
                    <p className={cn("mt-2 text-[10px] font-black", getTypeClass(sale))}>
                      {getTypeLabel(sale)}
                    </p>
                  </div>
                </div>

                <div className="mt-3 grid grid-cols-3 gap-2">
                  <div className="rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.58)] p-2">
                    <p className="text-[9px] font-black uppercase tracking-[0.10em] text-[rgb(var(--btp-text-soft))]">
                      Total
                    </p>
                    <p className="number-display mt-1 text-[11px] font-black text-[rgb(var(--btp-text))]">
                      {formatRupiah(sale.total_amount)}
                    </p>
                  </div>

                  <div className="rounded-xl border border-emerald-400/15 bg-emerald-400/[0.045] p-2">
                    <p className="text-[9px] font-black uppercase tracking-[0.10em] text-[rgb(var(--btp-text-soft))]">
                      Terbayar
                    </p>
                    <p
                      className={cn(
                        "number-display mt-1 text-[11px] font-black",
                        isVoidStatus(sale.payment_status)
                          ? "text-[rgb(var(--btp-text-soft))]"
                          : "text-emerald-300",
                      )}
                    >
                      {isVoidStatus(sale.payment_status)
                        ? "-"
                        : formatRupiah(sale.paid_amount)}
                    </p>
                  </div>

                  <div className="rounded-xl border border-rose-400/15 bg-rose-400/[0.045] p-2">
                    <p className="text-[9px] font-black uppercase tracking-[0.10em] text-[rgb(var(--btp-text-soft))]">
                      Balance
                    </p>
                    <p className="number-display mt-1 text-[11px] font-black text-rose-300">
                      {sale.remaining_amount > 0
                        ? formatRupiah(sale.remaining_amount)
                        : "—"}
                    </p>
                  </div>
                </div>
              </button>
            ))
          )}
        </div>

        <div className="flex flex-col gap-2 border-t border-[rgb(var(--btp-border))] px-4 py-3 text-xs text-[rgb(var(--btp-text-soft))] sm:flex-row sm:items-center sm:justify-between">
          <span>
            {activeResult?.response ? `${paginatedSales.length} dari ${totalCount} transaksi` : "—"}
          </span>

          <div className="flex items-center justify-end gap-1">
            <button
              type="button"
              aria-label="Halaman sebelumnya"
              disabled={currentPage === 1}
              onClick={() => setCurrentPage((page) => Math.max(page - 1, 1))}
              className="live-sales-detail-link inline-flex min-h-9 cursor-pointer items-center justify-center gap-1 rounded-lg px-2 transition hover:bg-white/[0.055] disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ChevronLeft className="size-4" />
            </button>

            <span className="rounded-lg bg-[rgb(var(--btp-primary))] text-[rgb(var(--btp-primary-foreground))] px-3 py-1.5 text-xs font-black text-[rgb(var(--btp-primary-foreground))]">
              {currentPage}
            </span>

            <button
              type="button"
              aria-label="Halaman berikutnya"
              disabled={currentPage === totalPages}
              onClick={() =>
                setCurrentPage((page) => Math.min(page + 1, totalPages))
              }
              className="live-sales-detail-link inline-flex min-h-9 cursor-pointer items-center justify-center gap-1 rounded-lg px-2 transition hover:bg-white/[0.055] disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ChevronRight className="size-4" />
            </button>
          </div>
        </div>
      </div>
    </main>
  );
}