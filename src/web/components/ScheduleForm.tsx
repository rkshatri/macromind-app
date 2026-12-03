import type { DaySchedule, Schedule, ScheduleBlock } from '../../shared/types';
import { hmToMinutes, minutesToHM } from '../lib/format';
import { Segmented, Toggle } from './Segmented';

export interface DayDraft {
  wake: string;
  sleep: string;
  work: { on: boolean; start: string; end: string };
  workout: { on: boolean; time: string; duration: number; intensity: 'light' | 'moderate' | 'hard' };
  /** Blocks we don't edit here (e.g. "busy"), preserved as-is. */
  extra: ScheduleBlock[];
}

export interface ScheduleDraft {
  same: boolean;
  weekday: DayDraft;
  weekend: DayDraft;
}

const WEEKEND = [0, 6] as const;

export function defaultDay(): DayDraft {
  return {
    wake: '07:00',
    sleep: '23:00',
    work: { on: true, start: '09:00', end: '17:00' },
    workout: { on: false, time: '18:00', duration: 60, intensity: 'moderate' },
    extra: [],
  };
}

export function defaultScheduleDraft(): ScheduleDraft {
  const weekend = defaultDay();
  weekend.wake = '08:00';
  weekend.work.on = false;
  return { same: true, weekday: defaultDay(), weekend };
}

function dayFrom(s: DaySchedule): DayDraft {
  const d = defaultDay();
  d.wake = s.wake;
  d.sleep = s.sleep;
  const work = s.blocks.find((b) => b.kind === 'work');
  const wo = s.blocks.find((b) => b.kind === 'workout');
  d.work = work ? { on: true, start: work.start, end: work.end } : { ...d.work, on: false };
  if (wo) {
    let dur = hmToMinutes(wo.end) - hmToMinutes(wo.start);
    if (dur <= 0) dur += 1440;
    d.workout = { on: true, time: wo.start, duration: dur, intensity: wo.intensity ?? 'moderate' };
  } else d.workout.on = false;
  d.extra = s.blocks.filter((b) => b !== work && b !== wo);
  return d;
}

function dayTo(d: DayDraft): DaySchedule {
  const blocks: ScheduleBlock[] = [...d.extra];
  if (d.work.on) blocks.push({ kind: 'work', start: d.work.start, end: d.work.end, label: 'Work' });
  if (d.workout.on)
    blocks.push({
      kind: 'workout',
      start: d.workout.time,
      end: minutesToHM(hmToMinutes(d.workout.time) + d.workout.duration),
      intensity: d.workout.intensity,
      label: 'Workout',
    });
  blocks.sort((a, b) => hmToMinutes(a.start) - hmToMinutes(b.start));
  return { wake: d.wake, sleep: d.sleep, blocks };
}

export function draftFromSchedule(s: Schedule | null): ScheduleDraft {
  if (!s) return defaultScheduleDraft();
  const weekday = dayFrom(s.default);
  const we = s.weekdays?.[6] ?? s.weekdays?.[0];
  return { same: !we, weekday, weekend: we ? dayFrom(we) : { ...dayFrom(s.default) } };
}

/** Build the API Schedule. `default` = weekdays; Sat (6) and Sun (0) get the weekend day if not "same every day". */
export function toSchedule(d: ScheduleDraft, base?: Schedule | null): Schedule {
  const weekdays: Schedule['weekdays'] = { ...(base?.weekdays ?? {}) };
  for (const w of WEEKEND) delete weekdays[w];
  if (!d.same) {
    const we = dayTo(d.weekend);
    for (const w of WEEKEND) weekdays[w] = we;
  }
  return { default: dayTo(d.weekday), weekdays };
}

export function validateSchedule(d: ScheduleDraft): string | null {
  for (const [name, day] of [['', d.weekday], [' (weekend)', d.weekend]] as const) {
    if (name && d.same) continue;
    if (!day.wake || !day.sleep) return `Set wake and sleep times${name}.`;
    if (day.work.on && hmToMinutes(day.work.end) <= hmToMinutes(day.work.start) && hmToMinutes(day.work.start) < hmToMinutes(day.sleep))
      return `Work should end after it starts${name}.`;
  }
  return null;
}

function TimeField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      <input type="time" className="input" value={value} onChange={(e) => e.target.value && onChange(e.target.value)} required />
    </label>
  );
}

function DayFields({ day, onChange }: { day: DayDraft; onChange: (d: DayDraft) => void }) {
  return (
    <div className="stack">
      <div className="grid-2">
        <TimeField label="Wake up" value={day.wake} onChange={(wake) => onChange({ ...day, wake })} />
        <TimeField label="Go to sleep" value={day.sleep} onChange={(sleep) => onChange({ ...day, sleep })} />
      </div>

      <div className="subcard">
        <Toggle label="Work or school" checked={day.work.on} onChange={(on) => onChange({ ...day, work: { ...day.work, on } })} hint="We’ll fit meals around it." />
        {day.work.on && (
          <div className="grid-2">
            <TimeField label="From" value={day.work.start} onChange={(start) => onChange({ ...day, work: { ...day.work, start } })} />
            <TimeField label="To" value={day.work.end} onChange={(end) => onChange({ ...day, work: { ...day.work, end } })} />
          </div>
        )}
      </div>

      <div className="subcard">
        <Toggle
          label="Workout"
          checked={day.workout.on}
          onChange={(on) => onChange({ ...day, workout: { ...day.workout, on } })}
          hint="Adds pre- and post-workout fuel."
        />
        {day.workout.on && (
          <div className="stack">
            <div className="grid-2">
              <TimeField label="Starts at" value={day.workout.time} onChange={(time) => onChange({ ...day, workout: { ...day.workout, time } })} />
              <label className="field">
                <span className="field-label">Duration</span>
                <select
                  className="input select"
                  value={day.workout.duration}
                  onChange={(e) => onChange({ ...day, workout: { ...day.workout, duration: Number(e.target.value) } })}
                >
                  {[30, 45, 60, 75, 90, 120].map((m) => (
                    <option key={m} value={m}>
                      {m} min
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <Segmented
              label="Intensity"
              value={day.workout.intensity}
              options={[
                { value: 'light', label: 'Light' },
                { value: 'moderate', label: 'Moderate' },
                { value: 'hard', label: 'Hard' },
              ]}
              onChange={(intensity) => onChange({ ...day, workout: { ...day.workout, intensity } })}
            />
          </div>
        )}
      </div>
    </div>
  );
}

export function ScheduleFields({ draft, onChange }: { draft: ScheduleDraft; onChange: (d: ScheduleDraft) => void }) {
  return (
    <div className="stack-lg">
      <Toggle
        label="Same every day"
        checked={draft.same}
        onChange={(same) => onChange({ ...draft, same })}
        hint={draft.same ? 'Turn off to set weekends separately.' : 'Weekdays are Mon–Fri; weekend is Sat–Sun.'}
      />
      {draft.same ? (
        <DayFields day={draft.weekday} onChange={(weekday) => onChange({ ...draft, weekday })} />
      ) : (
        <>
          <section className="stack">
            <h3 className="h3">Weekdays</h3>
            <DayFields day={draft.weekday} onChange={(weekday) => onChange({ ...draft, weekday })} />
          </section>
          <section className="stack">
            <h3 className="h3">Weekend</h3>
            <DayFields day={draft.weekend} onChange={(weekend) => onChange({ ...draft, weekend })} />
          </section>
        </>
      )}
    </div>
  );
}
