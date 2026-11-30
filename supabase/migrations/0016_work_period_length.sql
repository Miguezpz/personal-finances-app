-- =============================================================================
-- 0016 · Spec 016 fix: pay period length follows the configurable cut-off days.
-- 0015 required 13–16 day periods (work_end - work_start between 12 and 15), which only holds for
-- the default cut-offs 23/8. Cut-off days are configurable (2–28, pp2 < pp1), e.g. 28/2 gives
-- periods of 2–26 days, which 0015 rejected. The domain (src/domain/work-periods.ts) decides the
-- range; the database only guards against nonsense: an ordered range of at most one month.
-- =============================================================================

alter table public.work_pay_periods drop constraint work_pay_periods_check;
alter table public.work_pay_periods
  add constraint work_pay_periods_range_check
  check (work_end >= work_start and work_end - work_start <= 30);
