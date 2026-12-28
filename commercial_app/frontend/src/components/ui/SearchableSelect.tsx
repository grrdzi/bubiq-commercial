import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Search, X } from "lucide-react";

export type SearchableSelectOption = {
  value: string | number;
  label: string;
  description?: string;
  searchText?: string;
  disabled?: boolean;
  count?: number;
};

type SearchableSelectProps = {
  value: string | number | "";
  options: SearchableSelectOption[];
  onChange: (value: string | number | "") => void;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyMessage?: string;
  disabled?: boolean;
  clearable?: boolean;
  searchable?: boolean;
  searchThreshold?: number;
  startIcon?: ReactNode;
  className?: string;
  triggerClassName?: string;
  menuClassName?: string;
  maxMenuHeightClassName?: string;
  ariaLabel?: string;
};

type MenuPosition = {
  left: number;
  top: number;
  width: number;
  maxHeight: number;
  opensUpward: boolean;
};

function normalizeSearch(value: string) {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLocaleLowerCase("id-ID");
}

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}

export default function SearchableSelect({
  value,
  options,
  onChange,
  placeholder = "Pilih data",
  searchPlaceholder = "Cari pilihan...",
  emptyMessage = "Pilihan tidak ditemukan",
  disabled = false,
  clearable = false,
  searchable,
  searchThreshold = 7,
  startIcon,
  className = "",
  triggerClassName = "",
  menuClassName = "",
  maxMenuHeightClassName = "max-h-72",
  ariaLabel,
}: SearchableSelectProps) {
  const listboxId = useId();
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [activeIndex, setActiveIndex] = useState(-1);
  const [menuPosition, setMenuPosition] = useState<MenuPosition | null>(null);

  const showSearch = searchable ?? options.length >= searchThreshold;

  const selectedOption = useMemo(
    () =>
      options.find((option) => String(option.value) === String(value)) || null,
    [options, value],
  );

  const filteredOptions = useMemo(() => {
    const keyword = normalizeSearch(search);
    if (!keyword) return options;

    return options.filter((option) => {
      const searchableText = normalizeSearch(
        [
          option.label,
          option.description || "",
          option.searchText || "",
          option.value,
        ].join(" "),
      );

      return searchableText.includes(keyword);
    });
  }, [options, search]);

  const closeMenu = () => {
    setOpen(false);
    setSearch("");
    setActiveIndex(-1);
    setMenuPosition(null);
  };

  const updateMenuPosition = () => {
    const trigger = triggerRef.current;
    if (!trigger) return;

    const rect = trigger.getBoundingClientRect();
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const viewportPadding = 12;
    const menuGap = 8;
    const desiredMaxHeight = 360;
    const minUsefulHeight = 180;
    const belowSpace = viewportHeight - rect.bottom - viewportPadding - menuGap;
    const aboveSpace = rect.top - viewportPadding - menuGap;
    const opensUpward = belowSpace < minUsefulHeight && aboveSpace > belowSpace;
    const availableHeight = opensUpward ? aboveSpace : belowSpace;
    const maxHeight = clamp(availableHeight, 140, desiredMaxHeight);
    const width = clamp(rect.width, 220, viewportWidth - viewportPadding * 2);
    const left = clamp(rect.left, viewportPadding, viewportWidth - width - viewportPadding);
    const top = opensUpward
      ? Math.max(viewportPadding, rect.top - maxHeight - menuGap)
      : Math.min(viewportHeight - viewportPadding, rect.bottom + menuGap);

    setMenuPosition({ left, top, width, maxHeight, opensUpward });
  };

  useEffect(() => {
    if (!open) return;

    updateMenuPosition();

    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        !rootRef.current?.contains(target) &&
        !menuRef.current?.contains(target)
      ) {
        closeMenu();
      }
    };

    const handleViewportChange = () => updateMenuPosition();

    document.addEventListener("mousedown", handlePointerDown);
    window.addEventListener("resize", handleViewportChange);
    window.addEventListener("scroll", handleViewportChange, true);

    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      window.removeEventListener("resize", handleViewportChange);
      window.removeEventListener("scroll", handleViewportChange, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;

    const selectedIndex = filteredOptions.findIndex(
      (option) => String(option.value) === String(value),
    );

    const timer = window.setTimeout(() => {
      if (showSearch) searchInputRef.current?.focus();
      else optionRefs.current[Math.max(selectedIndex, 0)]?.focus();
    }, 20);

    return () => window.clearTimeout(timer);
  }, [filteredOptions, open, showSearch, value]);

  useEffect(() => {
    if (activeIndex < 0) return;
    optionRefs.current[activeIndex]?.scrollIntoView({ block: "nearest" });
  }, [activeIndex]);

  const selectOption = (option: SearchableSelectOption) => {
    if (option.disabled) return;
    onChange(option.value);
    closeMenu();
    window.setTimeout(() => triggerRef.current?.focus(), 0);
  };

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (!open) {
      if (["Enter", " ", "ArrowDown", "ArrowUp"].includes(event.key)) {
        event.preventDefault();
        if (!disabled) {
          const selectedIndex = options.findIndex(
            (option) => String(option.value) === String(value),
          );
          setActiveIndex(selectedIndex >= 0 ? selectedIndex : options.length > 0 ? 0 : -1);
          setOpen(true);
        }
      }
      return;
    }

    if (event.key === "Escape") {
      event.preventDefault();
      closeMenu();
      triggerRef.current?.focus();
      return;
    }

    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((current) => {
        if (filteredOptions.length === 0) return -1;
        let next = current;
        do {
          next = (next + 1) % filteredOptions.length;
        } while (filteredOptions[next]?.disabled && next !== current);
        return next;
      });
      return;
    }

    if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((current) => {
        if (filteredOptions.length === 0) return -1;
        let next = current < 0 ? 0 : current;
        do {
          next = (next - 1 + filteredOptions.length) % filteredOptions.length;
        } while (filteredOptions[next]?.disabled && next !== current);
        return next;
      });
      return;
    }

    if (event.key === "Enter" && activeIndex >= 0) {
      event.preventDefault();
      const option = filteredOptions[activeIndex];
      if (option) selectOption(option);
    }
  };

  const menu =
    open && !disabled && menuPosition && typeof document !== "undefined"
      ? createPortal(
          <div
            ref={menuRef}
            id={listboxId}
            role="listbox"
            aria-label={ariaLabel || placeholder}
            onKeyDown={handleKeyDown}
            className={`forma-select-popover fixed z-[30050] overflow-hidden rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] text-[rgb(var(--btp-text))] shadow-[0_24px_80px_rgba(0,0,0,0.30)] ring-1 ring-black/5 ${menuClassName}`}
            style={{
              left: menuPosition.left,
              top: menuPosition.top,
              width: menuPosition.width,
              maxHeight: menuPosition.maxHeight,
              transformOrigin: menuPosition.opensUpward ? "bottom" : "top",
            }}
          >
            {showSearch && (
              <div className="border-b border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] p-2.5">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[rgb(var(--btp-text-muted))]" />
                  <input
                    ref={searchInputRef}
                    value={search}
                    onChange={(event) => {
                      setSearch(event.target.value);
                      setActiveIndex(options.length > 0 ? 0 : -1);
                    }}
                    onKeyDown={handleKeyDown}
                    placeholder={searchPlaceholder}
                    className="h-10 w-full rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2))] pl-9 pr-9 text-xs font-bold text-[rgb(var(--btp-text))] outline-none transition placeholder:text-[rgb(var(--btp-text-muted))] focus:border-[rgb(var(--btp-primary-border))] focus:ring-2 focus:ring-[rgb(var(--btp-primary-soft))]"
                  />
                  {search && (
                    <button
                      type="button"
                      onClick={() => setSearch("")}
                      className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 cursor-pointer items-center justify-center rounded-lg text-[rgb(var(--btp-text-muted))] transition hover:bg-[rgb(var(--btp-surface-3))] hover:text-[rgb(var(--btp-text))]"
                      aria-label="Hapus pencarian"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            )}

            <div
              className={`${maxMenuHeightClassName} overflow-y-auto overscroll-contain p-1.5`}
              style={{ maxHeight: showSearch ? menuPosition.maxHeight - 66 : menuPosition.maxHeight }}
            >
              {filteredOptions.length === 0 ? (
                <div className="px-4 py-9 text-center text-xs font-semibold text-[rgb(var(--btp-text-muted))]">
                  {emptyMessage}
                </div>
              ) : (
                filteredOptions.map((option, index) => {
                  const selected = String(option.value) === String(value);
                  const active = index === activeIndex;

                  return (
                    <button
                      key={`${String(option.value)}-${index}`}
                      ref={(element) => {
                        optionRefs.current[index] = element;
                      }}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      disabled={option.disabled}
                      onMouseEnter={() => setActiveIndex(index)}
                      onClick={() => selectOption(option)}
                      className={`flex w-full cursor-pointer items-start gap-3 rounded-xl px-3 py-2.5 text-left outline-none transition ${
                        selected
                          ? "bg-[rgb(var(--btp-primary-soft))] text-[rgb(var(--btp-primary))]"
                          : active
                            ? "bg-[rgb(var(--btp-surface-3))] text-[rgb(var(--btp-text))]"
                            : "text-[rgb(var(--btp-text))] hover:bg-[rgb(var(--btp-surface-2))]"
                      } ${option.disabled ? "cursor-not-allowed opacity-40" : ""}`}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block whitespace-normal break-words text-xs font-black leading-snug">
                          {option.label}
                        </span>
                        {option.description && (
                          <span className="mt-1 block whitespace-normal break-words text-[10px] font-semibold leading-snug text-[rgb(var(--btp-text-muted))]">
                            {option.description}
                          </span>
                        )}
                      </span>

                      {typeof option.count === "number" && (
                        <span className="mt-0.5 shrink-0 rounded-full border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2))] px-2 py-0.5 text-[10px] font-black text-[rgb(var(--btp-text-soft))]">
                          {option.count}
                        </span>
                      )}

                      <span
                        className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition ${
                          selected
                            ? "border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary))] text-white"
                            : "border-[rgb(var(--btp-border))] text-transparent"
                        }`}
                      >
                        <Check className="h-3 w-3" strokeWidth={3} />
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>,
          document.body,
        )
      : null;

  return (
    <div ref={rootRef} className={`relative min-w-0 ${className}`}>
      <div className="relative">
        <button
          ref={triggerRef}
          type="button"
          disabled={disabled}
          aria-haspopup="listbox"
          aria-controls={open ? listboxId : undefined}
          aria-expanded={open}
          aria-label={ariaLabel}
          onClick={() => {
            if (disabled) return;
            if (!open) {
              const selectedIndex = options.findIndex(
                (option) => String(option.value) === String(value),
              );
              setActiveIndex(selectedIndex >= 0 ? selectedIndex : options.length > 0 ? 0 : -1);
            }
            setOpen((current) => !current);
          }}
          onKeyDown={handleKeyDown}
          className={`forma-select-trigger flex min-h-[44px] w-full cursor-pointer items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left text-[13px] font-bold outline-none transition ${
            open
              ? "border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-surface))] shadow-[0_0_0_3px_rgb(var(--btp-primary-soft))]"
              : "border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2))] hover:border-[rgb(var(--btp-border-strong))] hover:bg-[rgb(var(--btp-surface-3))]"
          } ${disabled ? "cursor-not-allowed opacity-50" : ""} ${triggerClassName}`}
        >
          {startIcon && (
            <span className="shrink-0 text-[rgb(var(--btp-text-muted))]">
              {startIcon}
            </span>
          )}

          <span className="min-w-0 flex-1">
            <span
              className={`block line-clamp-2 whitespace-normal break-words leading-snug ${
                selectedOption
                  ? "text-[rgb(var(--btp-text))]"
                  : "text-[rgb(var(--btp-text-muted))]"
              }`}
            >
              {selectedOption?.label || placeholder}
            </span>
            {selectedOption?.description && (
              <span className="mt-0.5 block line-clamp-2 whitespace-normal break-words text-[10px] font-semibold leading-snug text-[rgb(var(--btp-text-muted))]">
                {selectedOption.description}
              </span>
            )}
          </span>

          <ChevronDown
            className={`h-4 w-4 shrink-0 text-[rgb(var(--btp-text-muted))] transition-transform duration-200 ${
              open ? "rotate-180 text-[rgb(var(--btp-primary))]" : ""
            }`}
          />
        </button>

        {clearable && value !== "" && !disabled && (
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              onChange("");
              closeMenu();
            }}
            className="absolute right-9 top-1/2 flex h-7 w-7 -translate-y-1/2 cursor-pointer items-center justify-center rounded-lg text-[rgb(var(--btp-text-muted))] transition hover:bg-[rgb(var(--btp-surface-3))] hover:text-[rgb(var(--btp-text))]"
            aria-label="Hapus pilihan"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
      {menu}
    </div>
  );
}
