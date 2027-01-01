"use client";

/** Spec 018 · Filter by owner, search, and order by card or date. */
import { Search } from "lucide-react";
import { useTranslations } from "next-intl";
import { Chip } from "@/components/ui/chip";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { FILTERS, type MovementFilter, type MovementSort } from "./view";

interface Props {
  filter: MovementFilter;
  counts: Record<MovementFilter, number>;
  query: string;
  sort: MovementSort;
  onFilter: (filter: MovementFilter) => void;
  onQuery: (query: string) => void;
  onSort: (sort: MovementSort) => void;
}

export function MovementFilters(props: Props) {
  const { filter, counts, query, sort, onFilter, onQuery, onSort } = props;
  const t = useTranslations("sharedCards");
  return (
    <div className="flex flex-col gap-3">
      <div
        role="group"
        aria-label={t("filtersLabel")}
        className="-mx-1 flex gap-2 overflow-x-auto px-1 py-0.5"
      >
        {FILTERS.map((f) => (
          <Chip
            key={f}
            pressed={filter === f}
            onClick={() => onFilter(f)}
            data-testid={`filter-${f}`}
          >
            {t(`filter.${f}`)} <span className="tabular-nums">{counts[f]}</span>
          </Chip>
        ))}
      </div>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative sm:w-72">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            type="search"
            value={query}
            maxLength={80}
            onChange={(e) => onQuery(e.target.value)}
            placeholder={t("searchPlaceholder")}
            aria-label={t("search")}
            className="pl-9"
          />
        </div>
        <NativeSelect
          aria-label={t("sortLabel")}
          value={sort}
          onChange={(e) => onSort(e.target.value as MovementSort)}
        >
          <NativeSelectOption value="card">{t("sortByCard")}</NativeSelectOption>
          <NativeSelectOption value="date">{t("sortByDate")}</NativeSelectOption>
        </NativeSelect>
      </div>
    </div>
  );
}
