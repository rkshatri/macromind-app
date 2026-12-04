import type { DaySchedule, MealType, Schedule, SlotKind } from '../shared/types';
import { fromMin, toMin, weekday } from './util';

export interface Slot {
  kind: SlotKind;
  /** Which foods are eligible (by Food.mealTypes). */
  mealType: MealType;
  minutes: number; // minutes since midnight (may exceed 1440 for late nights)
  time: string;
  label: string;
  /** Share of daily calories. Sums to 1 across the day. */
  share: number;
  /** Inside a work block → prefer quick foods. */
  onTheGo: boolean;
  /** Is this a full meal (main + sides) or a snack (1-2 snack items)? */
  isMeal: boolean;
  proteinBias: number; // multiplier on the protein share for this slot
  /** Set on slots that follow / precede a workout; the workout's name if the user gave one. */
  afterWorkout?: string | null;
  beforeWorkout?: string | null;
}

export const DEFAULT_SCHEDULE: Schedule = {
  default: { wake: '07:00', sleep: '23:00', blocks: [{ start: '09:00', end: '17:00', kind: 'work', label: 'Work' }] },
  weekdays: {},
};

export function dayScheduleFor(s: Schedule, date: string): DaySchedule {
  return s.weekdays?.[weekday(date)] ?? s.default;
}

const LABEL: Record<SlotKind, string> = {
  breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', snack: 'Snack',
  pre_workout: 'Pre-workout', post_workout: 'Post-workout',
};

const SHARES: Record<number, number[]> = {
  3: [0.3, 0.35, 0.35],
  4: [0.25, 0.3, 0.3, 0.15],
  5: [0.22, 0.27, 0.29, 0.11, 0.11],
};

interface Interval { start: number; end: number; kind: string; name: string | null }

const GENERIC = new Set(['workout', 'busy', 'work', '']);
/** The user's own name for a block ("Yoga"), or null for the default labels. */
const nameOf = (label?: string) => (label && !GENERIC.has(label.trim().toLowerCase()) ? label.trim() : null);

function normalize(ds: DaySchedule) {
  const wake = toMin(ds.wake);
  let sleep = toMin(ds.sleep);
  if (sleep <= wake) sleep += 1440;
  const blocks: Interval[] = ds.blocks.map((b) => {
    let s = toMin(b.start), e = toMin(b.end);
    if (s < wake) s += 1440;
    if (e <= s) e += 1440;
    return { start: s, end: e, kind: b.kind, name: nameOf(b.label) };
  });
  return { wake, sleep, blocks };
}

/**
 * Move t out of hard conflicts (workouts, busy blocks) to the nearest free minute within [lo, hi].
 * `before`: how long before a workout this slot must be (a full meal needs longer to settle than a snack).
 */
function avoid(t: number, hard: Interval[], lo: number, hi: number, before = 30): number {
  const conflict = (x: number) => hard.find((b) => x > b.start - (b.kind === 'workout' ? before : 30) && x < b.end + 15);
  if (!conflict(t)) return t;
  for (let d = 15; d <= 240; d += 15) {
    for (const c of [t - d, t + d]) if (c >= lo && c <= hi && !conflict(c)) return c;
  }
  return t;
}

/**
 * Turn a day's schedule into meal slots.
 * Main meals anchor to wake/sleep, snacks fill the longest gaps, workouts get pre/post fueling,
 * and learned timing (from when the user actually eats) pulls slots toward their habits.
 */
export function buildSlots(
  ds: DaySchedule,
  mealsPerDay: 3 | 4 | 5,
  learned: Partial<Record<SlotKind, { minutes: number; n: number }>> = {},
): Slot[] {
  const { wake, sleep, blocks } = normalize(ds);
  const hard = blocks.filter((b) => b.kind === 'workout' || b.kind === 'busy');
  const work = blocks.filter((b) => b.kind === 'work');
  const workouts = blocks.filter((b) => b.kind === 'workout');
  const lo = wake + 15, hi = sleep - 90;

  const pull = (kind: SlotKind, t: number) => {
    const l = learned[kind];
    if (!l || l.n < 3) return t;
    let lm = l.minutes;
    if (lm < wake) lm += 1440;
    const w = Math.min(0.7, l.n / 10);
    return Math.round(((1 - w) * t + w * lm) / 15) * 15;
  };

  let breakfast = pull('breakfast', wake + 45);
  let dinner = pull('dinner', Math.max(Math.min(sleep - 180, wake + 13 * 60), wake + 9 * 60));
  let lunch = pull('lunch', Math.round(((breakfast + dinner) / 2) / 15) * 15);
  // Full meals stay at least an hour clear of a workout's start.
  breakfast = avoid(Math.max(lo, breakfast), hard, lo, hi, 60);
  lunch = avoid(Math.max(lunch, breakfast + 150), hard, breakfast + 150, dinner - 150, 60);
  dinner = avoid(Math.min(hi, dinner), hard, lunch + 180, hi, 60);

  const shares = SHARES[mealsPerDay];
  const slots: Slot[] = [
    mk('breakfast', 'breakfast', breakfast, shares[0], true),
    mk('lunch', 'lunch', lunch, shares[1], true),
    mk('dinner', 'dinner', dinner, shares[2], true),
  ];

  // Snacks go in the largest gaps between existing meals (or before sleep).
  for (let i = 3; i < mealsPerDay; i++) {
    const times = slots.map((s) => s.minutes).sort((a, b) => a - b);
    const gaps: [number, number][] = [];
    for (let j = 0; j < times.length - 1; j++) gaps.push([times[j], times[j + 1]]);
    gaps.push([times[times.length - 1], sleep - 30]);
    gaps.sort((a, b) => (b[1] - b[0]) - (a[1] - a[0]));
    const [a, b] = gaps[0];
    const t = avoid(Math.round(((a + b) / 2) / 15) * 15, hard, a + 60, b - 60);
    slots.push(mk('snack', 'snack', pull('snack', t), shares[i], false));
  }

  // Workout fueling.
  workouts.sort((a, b) => a.start - b.start);
  for (const w of workouts) {
    const before = slots.filter((s) => s.minutes <= w.start - 30).sort((a, b) => b.minutes - a.minutes)[0];
    if (!before || w.start - before.minutes > 150) {
      const t = Math.max(lo, w.start - 60);
      // Only if there's time to eat it: no snack the moment you walk into class.
      if (t <= w.start - 30) {
        const s = mk('pre_workout', 'snack', t, 0.08, false);
        s.proteinBias = 0.8;
        s.beforeWorkout = w.name ?? '';
        if (w.name) s.label = `Before ${w.name}`;
        slots.push(s);
      }
    }
    const after = slots.filter((s) => s.minutes >= w.end).sort((a, b) => a.minutes - b.minutes)[0];
    if (after && after.minutes - w.end <= 120) {
      after.proteinBias = 1.35;
      if (!after.isMeal) after.kind = 'post_workout';
      after.afterWorkout = w.name ?? '';
      after.label = after.isMeal
        ? `${LABEL[after.kind]} · ${w.name ? `after ${w.name}` : 'post-workout'}`
        : w.name ? `After ${w.name}` : LABEL.post_workout;
    } else if (w.end + 30 <= hi + 60 && !workouts.some((o) => o !== w && w.end + 30 > o.start - 20 && w.end + 30 < o.end)) {
      // (Skipped when the next workout starts right away: its own post-workout slot covers both.)
      const s = mk('post_workout', 'snack', w.end + 30, 0.1, false);
      s.proteinBias = 1.5;
      s.afterWorkout = w.name ?? '';
      if (w.name) s.label = `After ${w.name}`;
      slots.push(s);
    }
  }

  // A snack sandwiched between two workouts is recovery from one and fuel for the next.
  for (const s of slots) {
    if (s.isMeal || s.kind !== 'post_workout') continue;
    const next = workouts.find((w) => w.start > s.minutes && w.start - s.minutes <= 90);
    if (next) {
      s.label = s.afterWorkout && next.name ? `Between ${s.afterWorkout} and ${next.name}` : 'Between workouts';
      s.beforeWorkout = next.name ?? '';
      s.proteinBias = 1.1;
    }
  }

  // Normalize shares to 1 and finalize times / on-the-go flags.
  const total = slots.reduce((a, s) => a + s.share, 0);
  for (const s of slots) {
    s.share /= total;
    s.time = fromMin(s.minutes);
    s.onTheGo = work.some((b) => s.minutes >= b.start && s.minutes < b.end);
  }
  return slots.sort((a, b) => a.minutes - b.minutes);

  function mk(kind: SlotKind, mealType: MealType, minutes: number, share: number, isMeal: boolean): Slot {
    return { kind, mealType, minutes, time: fromMin(minutes), label: LABEL[kind], share, onTheGo: false, isMeal, proteinBias: 1 };
  }
}
