import type { DaySchedule, Schedule, ScheduleBlock } from '../../shared/types';
import { hmToMinutes, minutesToHM } from '../lib/format';
import { Segmented, Toggle } from './Segmented';

export interface DayDraft {
  wake: string;
  sleep: string;
  work: { on: boolean; start: string; end: string };
  workout: { on: boolean; time: string; duration: number; intensity: Intensity; name?: string };
  /** Second and third workouts on the same day (two-a-days). */
  moreWorkouts?: Workout[];
  /** Meetings, classes, pickups: no meal gets planned inside these. */
  busy?: Busy[];
  /** Blocks we don't edit here (e.g. "busy"), preserved as-is. */
  extra: ScheduleBlock[];
}

type Intensity = 'light' | 'moderate' | 'hard';
interface Workout { time: string; duration: number; intensity: Intensity; name?: string }
interface Busy { start: string; end: string; name?: string }
const MAX_WORKOUTS = 3;
const MAX_BUSY = 4; // with work + 3 workouts this stays within the API's 8 blocks a day
const GENERIC = /^(workout|busy|work)$/i;
const ownName = (label?: string) => (label && !GENERIC.test(label.trim()) ? label.trim() : '');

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
    workout: { on: true, time: '18:00', duration: 60, intensity: 'moderate' },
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
  const wos = s.blocks.filter((b) => b.kind === 'workout').sort((a, b) => hmToMinutes(a.start) - hmToMinutes(b.start));
  const wo = wos[0];
  const toWorkout = (b: ScheduleBlock): Workout => {
    let dur = hmToMinutes(b.end) - hmToMinutes(b.start);
    if (dur <= 0) dur += 1440;
    return { time: b.start, duration: dur, intensity: b.intensity ?? 'moderate', name: ownName(b.label) };
  };
  d.work = work ? { on: true, start: work.start, end: work.end } : { ...d.work, on: false };
  if (wo) d.workout = { on: true, ...toWorkout(wo) };
  else d.workout.on = false;
  d.moreWorkouts = wos.slice(1).map(toWorkout);
  d.busy = s.blocks.filter((b) => b.kind === 'busy').map((b) => ({ start: b.start, end: b.end, name: ownName(b.label) }));
  d.extra = s.blocks.filter((b) => b !== work && b.kind !== 'workout' && b.kind !== 'busy');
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
      label: d.workout.name?.trim() || 'Workout',
    });
  if (d.workout.on)
    for (const w of d.moreWorkouts ?? [])
      blocks.push({ kind: 'workout', start: w.time, end: minutesToHM(hmToMinutes(w.time) + w.duration), intensity: w.intensity, label: w.name?.trim() || 'Workout' });
  for (const b of d.busy ?? []) blocks.push({ kind: 'busy', start: b.start, end: b.end, label: b.name?.trim() || 'Busy' });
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
    if (day.workout.on) {
      const all = [day.workout, ...(day.moreWorkouts ?? [])].map((w) => ({ s: hmToMinutes(w.time), e: hmToMinutes(w.time) + w.duration })).sort((a, b) => a.s - b.s);
      for (let i = 1; i < all.length; i++) if (all[i].s < all[i - 1].e) return `Two workouts overlap${name}. Change one of the start times.`;
    }
    for (const b of day.busy ?? [])
      if (hmToMinutes(b.end) <= hmToMinutes(b.start)) return `${b.name?.trim() || 'A busy time'} should end after it starts${name}.`;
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
            <WorkoutFields w={day.workout} onChange={(w) => onChange({ ...day, workout: { ...day.workout, ...w } })} />
            {(day.moreWorkouts ?? []).map((w, i) => (
              <div key={i} className="stack workout-extra">
                <div className="row between">
                  <span className="field-label">{i === 0 ? 'Second workout' : 'Third workout'}</span>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => onChange({ ...day, moreWorkouts: (day.moreWorkouts ?? []).filter((_, j) => j !== i) })}
                  >
                    Remove
                  </button>
                </div>
                <WorkoutFields
                  w={w}
                  onChange={(nw) => onChange({ ...day, moreWorkouts: (day.moreWorkouts ?? []).map((x, j) => (j === i ? nw : x)) })}
                />
              </div>
            ))}
            {1 + (day.moreWorkouts?.length ?? 0) < MAX_WORKOUTS && (
              <button
                type="button"
                className="link-btn"
                onClick={() => {
                  const last = [day.workout, ...(day.moreWorkouts ?? [])].at(-1)!;
                  const time = minutesToHM(Math.min(hmToMinutes(last.time) + last.duration + 120, 21 * 60));
                  onChange({ ...day, moreWorkouts: [...(day.moreWorkouts ?? []), { time, duration: 60, intensity: 'moderate' }] });
                }}
              >
                + Add another workout
              </button>
            )}
          </div>
        )}
      </div>

      <BusyFields day={day} onChange={onChange} />
    </div>
  );
}

function NameField({ value, placeholder, onChange }: { value: string; placeholder: string; onChange: (v: string) => void }) {
  return (
    <label className="field">
      <span className="field-label">
        Name <span className="muted">(optional)</span>
      </span>
      <input className="input" value={value} maxLength={40} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

function BusyFields({ day, onChange }: { day: DayDraft; onChange: (d: DayDraft) => void }) {
  const list = day.busy ?? [];
  const set = (busy: Busy[]) => onChange({ ...day, busy });
  return (
    <div className="subcard stack">
      <div>
        <span className="toggle-label">Busy times</span>
        <span className="hint block">Meetings, classes, pickups. We won’t plan a meal during these.</span>
      </div>
      {list.map((b, i) => (
        <div key={i} className="stack workout-extra">
          <div className="row between">
            <span className="field-label">Busy time {i + 1}</span>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => set(list.filter((_, j) => j !== i))}>
              Remove
            </button>
          </div>
          <NameField value={b.name ?? ''} placeholder="e.g. Team meeting, Class, School pickup" onChange={(name) => set(list.map((x, j) => (j === i ? { ...x, name } : x)))} />
          <div className="grid-2">
            <TimeField label="From" value={b.start} onChange={(start) => set(list.map((x, j) => (j === i ? { ...x, start } : x)))} />
            <TimeField label="To" value={b.end} onChange={(end) => set(list.map((x, j) => (j === i ? { ...x, end } : x)))} />
          </div>
        </div>
      ))}
      {list.length < MAX_BUSY && (
        <button
          type="button"
          className="link-btn"
          onClick={() => {
            const start = list.length ? minutesToHM(Math.min(hmToMinutes(list[list.length - 1].end) + 60, 20 * 60)) : '12:00';
            set([...list, { start, end: minutesToHM(hmToMinutes(start) + 60), name: '' }]);
          }}
        >
          + Add busy time
        </button>
      )}
    </div>
  );
}

function WorkoutFields({ w, onChange }: { w: Workout; onChange: (w: Workout) => void }) {
  return (
    <>
      <NameField value={w.name ?? ''} placeholder="e.g. Yoga, CrossFit, Run" onChange={(name) => onChange({ ...w, name })} />
      <div className="grid-2">
        <TimeField label="Starts at" value={w.time} onChange={(time) => onChange({ ...w, time })} />
        <label className="field">
          <span className="field-label">Duration</span>
          <select className="input select" value={w.duration} onChange={(e) => onChange({ ...w, duration: Number(e.target.value) })}>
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
        value={w.intensity}
        options={[
          { value: 'light', label: 'Light' },
          { value: 'moderate', label: 'Moderate' },
          { value: 'hard', label: 'Hard' },
        ]}
        onChange={(intensity) => onChange({ ...w, intensity })}
      />
    </>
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
