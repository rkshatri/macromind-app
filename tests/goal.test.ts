import { describe, expect, it } from 'vitest';
import { projectGoal, trendKgPerWeek } from '../src/core/goal';
import { addDays } from '../src/core/util';

const today = '2026-12-04';
const series = (start: number, perWeek: number, days: number, every = 2) =>
  Array.from({ length: Math.floor(days / every) + 1 }, (_, i) => ({ date: addDays(today, -days + i * every), kg: start + (perWeek * i * every) / 7 }));

describe('goal projection', () => {
  it('needs two weeks and three weigh-ins before trusting a trend', () => {
    expect(trendKgPerWeek(series(90, -0.5, 10))).toBeNull();
    expect(trendKgPerWeek(series(90, -0.5, 4, 2))).toBeNull();
    expect(trendKgPerWeek(series(90, -0.5, 21))).toBeCloseTo(-0.5, 2);
  });

  it('uses planned pace with no weigh-ins', () => {
    const g = projectGoal({ goalKg: 76, currentKg: 80, goal: 'lose', rate: 0.005, weights: [], today })!;
    expect(g.status).toBe('on_way');
    expect(g.basis).toBe('plan');
    expect(g.paceKgPerWeek).toBe(0.4);
    expect(g.weeks).toBe(10);
    expect(g.date).toBe(addDays(today, 70));
  });

  it('switches to the real trend once it moves toward the goal', () => {
    const g = projectGoal({ goalKg: 76, currentKg: 80, goal: 'lose', rate: 0.005, weights: series(82, -1, 21), today })!;
    expect(g.basis).toBe('trend');
    expect(g.paceKgPerWeek).toBeCloseTo(1, 1);
    expect(g.weeks).toBeCloseTo(4, 0);
  });

  it('falls back to plan pace and flags a stall when the trend goes the wrong way', () => {
    const g = projectGoal({ goalKg: 76, currentKg: 80, goal: 'lose', rate: 0.005, weights: series(79, 0.3, 21), today })!;
    expect(g.basis).toBe('plan');
    expect(g.stalled).toBe(true);
  });

  it('handles reached, maintain and mismatched goals', () => {
    expect(projectGoal({ goalKg: 80.2, currentKg: 80, goal: 'lose', rate: 0.005, weights: [], today })!.status).toBe('reached');
    expect(projectGoal({ goalKg: 76, currentKg: 80, goal: 'maintain', rate: 0, weights: [], today })!.status).toBe('paused');
    expect(projectGoal({ goalKg: 85, currentKg: 80, goal: 'lose', rate: 0.005, weights: [], today })!.status).toBe('mismatch');
    expect(projectGoal({ goalKg: null, currentKg: 80, goal: 'lose', rate: 0.005, weights: [], today })).toBeNull();
  });

  it('measures progress from where the goal was set', () => {
    const g = projectGoal({ goalKg: 75, startKg: 85, currentKg: 80, goal: 'lose', rate: 0.005, weights: [], today })!;
    expect(g.progress).toBeCloseTo(0.5);
    expect(g.toGoKg).toBe(5);
  });
});
