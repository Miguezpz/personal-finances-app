/**
 * Spec 016 · Work page wiring: flags on the list, totals, the "not in the demo" state, and the
 * period dialog deriving the period from a worked date. Synthetic data only.
 */
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { createMockProvider } from "@/data/mock/provider";
import type { DataProvider, SaveWorkPeriodInput } from "@/data/provider";
import { cents } from "@/domain/money";
import type { Uuid } from "@/domain/types";
import { EMPTY_WORK_DATA, type WorkData, type WorkPayPeriod } from "@/domain/work-types";
import { UNDO_TOAST_MS } from "@/features/expenses/quick-expense-hooks";
import { WorkPage } from "@/features/work/WorkPage";
import { RateDialog } from "@/features/work/WorkSettingsDialogs";
import { toast } from "sonner";
import { d } from "../../utils/fixtures";
import { renderWithProviders } from "../../utils/renderWithProviders";

vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

const EMP = "e1600000-0000-4000-8000-000000000001" as Uuid;

const data: WorkData = {
  ...EMPTY_WORK_DATA,
  employer: {
    id: EMP,
    name: "Acme",
    clientName: "Client",
    hiredOn: d("2025-01-01"),
    notes: "",
    weeklyMinutes: 2640,
    pp1StartDay: 23,
    pp2StartDay: 8,
    toleranceCents: cents(100),
    economyDaysPerYear: 3,
    sickDaysPerYear: 5,
    vacationDaysPerYear: 12,
  },
  rates: [
    {
      id: "r" as Uuid,
      employerId: EMP,
      position: "Agent",
      rateCents: cents(6000),
      validFrom: d("2025-01-01"),
      validTo: null,
      source: "portal",
      notes: "",
    },
  ],
  allowances: [
    {
      id: "a" as Uuid,
      employerId: EMP,
      name: "Allowance",
      amountCents: cents(30_000),
      paidWith: "pp2",
      validFrom: d("2025-01-01"),
      validTo: null,
      frozenFrom: d("2026-07-01"),
    },
  ],
  periods: [
    {
      id: "p1" as Uuid,
      employerId: EMP,
      kind: "pp2",
      workStart: d("2026-10-08"),
      workEnd: d("2026-10-22"),
      expectedPayDate: d("2026-10-30"),
      actualPayDate: d("2026-10-30"),
      recordedMinutes: 4800,
      hoursSource: "time_tracker",
      minutesBeforeRateChange: null,
      depositedCents: cents(450_000),
      cfdiTotalCents: cents(476_000),
      notes: "",
      specialDays: [],
    },
  ],
};

function liveProvider(): DataProvider & {
  savePeriod: ReturnType<typeof vi.fn>;
  removePeriod: ReturnType<typeof vi.fn>;
  saveRate: ReturnType<typeof vi.fn>;
} {
  const base = createMockProvider();
  const savePeriod = vi.fn(async (input: SaveWorkPeriodInput): Promise<WorkPayPeriod> => ({
    ...input,
    id: "p2" as Uuid,
    specialDays: input.specialDays.map((s, i) => ({ ...s, id: `s${i}` as Uuid })),
  }));
  const removePeriod = vi.fn(async () => {});
  const saveRate = vi.fn();
  return {
    ...base,
    capabilities: { canWrite: true, work: true, sharedCards: false },
    work: { ...base.work, load: async () => data, savePeriod, removePeriod, saveRate },
    savePeriod,
    removePeriod,
    saveRate,
  };
}

describe("WorkPage", () => {
  it("shows a period with its flags, paid hours and the yearly totals", async () => {
    renderWithProviders(<WorkPage />, { provider: liveProvider() });
    const card = await screen.findByTestId("work-period");
    expect(within(card).getByTestId("flag-hours_mismatch")).toHaveTextContent("Check hours");
    expect(within(card).getByTestId("flag-deposit_mismatch")).toHaveTextContent("Check deposit");
    expect(within(card).getByTestId("missing-minutes")).toHaveTextContent("40 min short");
    expect(screen.getAllByTestId("work-year").length).toBeGreaterThan(0);
    expect(screen.getByTestId("frozen-owed")).toHaveTextContent("Allowance");
  });

  it("says the section isn't part of the demo", () => {
    renderWithProviders(<WorkPage />);
    expect(screen.getByTestId("work-not-available")).toBeInTheDocument();
    expect(screen.queryByTestId("add-work-period")).toBeNull();
  });

  it("creates the next period from the latest one, deriving kind, dates and payday", async () => {
    const provider = liveProvider();
    renderWithProviders(<WorkPage />, { provider, locale: "es" });
    fireEvent.click(await screen.findByTestId("add-work-period"));
    expect(screen.getByTestId("period-range")).toHaveTextContent("Periodo 1");
    fireEvent.change(screen.getByLabelText("Horas (HH:MM)"), { target: { value: "90:00" } });
    fireEvent.change(screen.getByLabelText("Depositado"), { target: { value: "5,341" } });
    expect(await screen.findByTestId("period-preview")).toHaveTextContent("CFDI pendiente");
    fireEvent.click(screen.getByTestId("save-work-period"));
    await waitFor(() =>
      expect(provider.savePeriod).toHaveBeenCalledWith(
        expect.objectContaining({
          id: null,
          kind: "pp1",
          workStart: "2026-10-23",
          workEnd: "2026-11-07",
          expectedPayDate: "2026-11-13",
          recordedMinutes: 5400,
          depositedCents: 534_100,
        }),
      ),
    );
  });
});

describe("deleting a pay period (Undo)", () => {
  const undoAction = () => {
    const action = vi.mocked(toast).mock.calls.at(-1)?.[1]?.action;
    if (!action || typeof action !== "object" || !("onClick" in action)) throw new Error("no Undo");
    return () => action.onClick({} as never);
  };

  it("hides it at once and Undo brings it back without deleting", async () => {
    const provider = liveProvider();
    renderWithProviders(<WorkPage />, { provider });
    fireEvent.click(await screen.findByRole("button", { name: "Delete pay period" }));
    expect(screen.queryByTestId("work-period")).toBeNull();
    undoAction()();
    expect(await screen.findByTestId("work-period")).toBeInTheDocument();
    expect(provider.removePeriod).not.toHaveBeenCalled();
  });

  it("deletes it when the Undo window ends", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const provider = liveProvider();
      renderWithProviders(<WorkPage />, { provider });
      fireEvent.click(await screen.findByRole("button", { name: "Delete pay period" }));
      vi.advanceTimersByTime(UNDO_TOAST_MS);
      await waitFor(() => expect(provider.removePeriod).toHaveBeenCalledWith("p1"));
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("RateDialog", () => {
  it("refuses an overlapping dated rate before calling the server", async () => {
    const provider = liveProvider();
    renderWithProviders(
      <RateDialog employerId={EMP} item={null} rates={data.rates} onClose={() => {}} />,
      { provider },
    );
    fireEvent.change(screen.getByLabelText("Position"), { target: { value: "Agent" } });
    fireEvent.change(screen.getByLabelText("Rate per hour"), { target: { value: "70" } });
    fireEvent.change(screen.getByLabelText("From"), { target: { value: "2026-06-01" } });
    fireEvent.click(screen.getByTestId("work-rate-form-save"));
    expect(await screen.findByText("This rate overlaps another dated rate.")).toBeInTheDocument();
    expect(provider.saveRate).not.toHaveBeenCalled();
  });
});
