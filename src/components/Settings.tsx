"use client";

import { useEffect, useState } from "react";
import { importRoutines, saveSettings, useAppState } from "@/lib/store";
import { parseIcs, routinesFromIcs, type RoutineDraft } from "@/lib/icsImport";
import { cloudEnabled, signOut, useSync } from "@/lib/sync";
import { enablePush, hasSubscription, isIOS, isStandalone, pushSupported, sendTestPush } from "@/lib/push";
import type { Settings } from "@/lib/types";
import { getTheme, setTheme, type Theme } from "@/lib/theme";
import { widgetScript } from "@/lib/widgetScript";
import { Field, Segmented, Sheet, ghostButton, inputClass, outlineButton, primaryButton, smallSelect } from "./Sheet";

export const REMINDER_CHOICES = [
  { m: 1440, label: "1 day" },
  { m: 120, label: "2 hours" },
  { m: 60, label: "1 hour" },
  { m: 30, label: "30 min" },
  { m: 20, label: "20 min" },
  { m: 15, label: "15 min" },
  { m: 10, label: "10 min" },
  { m: 5, label: "5 min" },
  { m: 0, label: "At start" },
];

const label = (m: number) => REMINDER_CHOICES.find((c) => c.m === m)?.label ?? (m >= 60 && m % 60 === 0 ? `${m / 60}h` : `${m} min`);

/** Pick any number of reminders before something starts, including your own number of minutes. */
export function ReminderChips({ value, onChange }: { value: number[]; onChange: (v: number[]) => void }) {
  const [custom, setCustom] = useState("");
  const toggle = (m: number) => onChange(value.includes(m) ? value.filter((x) => x !== m) : [...value, m].sort((a, b) => b - a));
  const addCustom = () => {
    const n = Number(custom);
    if (n > 0 && !value.includes(n)) onChange([...value, n].sort((a, b) => b - a));
    setCustom("");
  };
  const extras = value.filter((m) => !REMINDER_CHOICES.some((c) => c.m === m));
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {[...REMINDER_CHOICES.map((c) => c.m), ...extras].sort((a, b) => b - a).map((m) => {
        const on = value.includes(m);
        return (
          <button
            type="button"
            key={m}
            aria-pressed={on}
            onClick={() => toggle(m)}
            className={`rounded-full px-3 py-[5px] text-[13px] font-medium transition-colors ${on ? "bg-accent text-accent-ink" : "bg-sunken text-muted hover:text-ink"}`}
          >
            {label(m)}
          </button>
        );
      })}
      <span className="flex items-center gap-1 rounded-full bg-sunken pl-3 pr-1 text-[13px] text-muted">
        <input
          inputMode="numeric"
          className="w-9 bg-transparent py-[5px] text-ink outline-none placeholder:text-muted"
          placeholder="45"
          value={custom}
          onChange={(e) => setCustom(e.target.value.replace(/\D/g, ""))}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              addCustom();
            }
          }}
          aria-label="Custom minutes before"
        />
        min
        <button type="button" className="rounded-full px-2 py-[3px] font-medium text-accent hover:bg-accent-soft" onClick={addCustom}>
          Add
        </button>
      </span>
    </div>
  );
}

const COUNTDOWN_CHOICES = [30, 14, 7, 3, 1, 0];

export function SettingsEditor({ onClose }: { onClose: () => void }) {
  const state = useAppState();
  const [form, setForm] = useState<Settings>(state.settings);
  const set = (patch: Partial<Settings>) => setForm((f) => ({ ...f, ...patch }));

  const save = () => {
    saveSettings(form);
    onClose();
  };

  return (
    <Sheet
      title="Settings"
      onClose={onClose}
      footer={
        <>
          <div className="flex-1" />
          <button className={ghostButton} onClick={onClose}>Cancel</button>
          <button className={primaryButton} onClick={save} disabled={form.dayEnd <= form.dayStart}>Save</button>
        </>
      }
    >
      <AppearanceSection />
      <ImportSection onDone={onClose} />

      <Field label="Normal working hours" hint="When a task has to move or the app finds it a time, it stays inside these hours. A list can have its own hours instead.">
        <div className="flex items-center gap-2">
          <input type="time" step={900} className={inputClass} value={form.dayStart} onChange={(e) => e.target.value && set({ dayStart: e.target.value })} />
          <span className="text-[13px] text-muted">to</span>
          <input type="time" step={900} className={inputClass} value={form.dayEnd} onChange={(e) => e.target.value && set({ dayEnd: e.target.value })} />
        </div>
      </Field>

      <Field label="Focus timer">
        <div className="flex flex-wrap items-center gap-2 text-[13.5px] text-ink-2">
          <select className={smallSelect} value={form.focusMinutes} onChange={(e) => set({ focusMinutes: Number(e.target.value) })} aria-label="Focus length">
            {[15, 20, 25, 30, 45, 50, 60, 90].map((n) => <option key={n} value={n}>{n} min</option>)}
          </select>
          <span>focus, then</span>
          <select className={smallSelect} value={form.breakMinutes} onChange={(e) => set({ breakMinutes: Number(e.target.value) })} aria-label="Break length">
            {[3, 5, 10, 15, 20].map((n) => <option key={n} value={n}>{n} min</option>)}
          </select>
          <span>break</span>
        </div>
      </Field>

      <h3 className="font-display mb-3 mt-7 text-[14px] font-semibold">Reminders</h3>
      <Field label="Appointments">
        <ReminderChips value={form.eventReminders} onChange={(eventReminders) => set({ eventReminders })} />
      </Field>
      <Field label="Tasks with a time">
        <ReminderChips value={form.reminders} onChange={(reminders) => set({ reminders })} />
      </Field>
      <Field label="Routines" hint="Any single task, event or routine can have its own instead.">
        <ReminderChips value={form.routineReminders} onChange={(routineReminders) => set({ routineReminders })} />
      </Field>

      <Field
        label="Constant reminders"
        hint="For appointments and high priority, from the moment they start until you tap the notification. Turn it on or off for any single item in the item."
      >
        <div className="flex flex-wrap items-center gap-2 text-[13.5px] text-ink-2">
          <span>Every</span>
          <select className={smallSelect} value={form.nagEvery} onChange={(e) => set({ nagEvery: Number(e.target.value) })}>
            {[2, 3, 5, 10, 15].map((n) => <option key={n} value={n}>{n} min</option>)}
          </select>
          <span>up to</span>
          <select className={smallSelect} value={form.nagTimes} onChange={(e) => set({ nagTimes: Number(e.target.value) })}>
            {[1, 3, 6, 10, 15].map((n) => <option key={n} value={n}>{n} times</option>)}
          </select>
        </div>
      </Field>

      <Field label="Did you do it?">
        <label className="mb-2.5 flex items-center gap-2 text-[13.5px]">
          <input type="checkbox" className="h-4 w-4 accent-[var(--accent)]" checked={form.askAfter} onChange={(e) => set({ askAfter: e.target.checked })} />
          Ask when a flexible task&apos;s time ends
        </label>
        {form.askAfter && (
          <div className="flex flex-wrap items-center gap-2 text-[13.5px] text-ink-2">
            <span>If I don&apos;t answer, ask again</span>
            <select className={smallSelect} value={form.followUps} onChange={(e) => set({ followUps: Number(e.target.value) })}>
              {[0, 1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n === 0 ? "never" : `${n} time${n > 1 ? "s" : ""}`}</option>)}
            </select>
            {form.followUps > 0 && (
              <>
                <span>every</span>
                <select className={smallSelect} value={form.followUpEvery} onChange={(e) => set({ followUpEvery: Number(e.target.value) })}>
                  {[5, 10, 15, 30].map((n) => <option key={n} value={n}>{n} min</option>)}
                </select>
              </>
            )}
          </div>
        )}
      </Field>

      <Field label="Journal" hint="At this time the planner asks how today went (once, if you haven't written it). Off: it never asks, the Journal page still works.">
        <label className="flex items-center gap-2 text-[13.5px]">
          <input
            type="checkbox"
            className="h-4 w-4 accent-[var(--accent)]"
            checked={(form.journalAt ?? "22:30") !== ""}
            onChange={(e) => set({ journalAt: e.target.checked ? "22:30" : "" })}
          />
          Ask how today went at
          <input
            type="time"
            className={smallSelect}
            value={form.journalAt ?? "22:30"}
            disabled={(form.journalAt ?? "22:30") === ""}
            onChange={(e) => set({ journalAt: e.target.value })}
          />
        </label>
      </Field>

      <Field label="Countdown alerts" hint="Sent at 9am for anything you're counting down to.">
        <div className="flex flex-wrap gap-1.5">
          {COUNTDOWN_CHOICES.map((d) => {
            const on = form.countdownAlerts.includes(d);
            return (
              <button
                type="button"
                key={d}
                aria-pressed={on}
                onClick={() => set({ countdownAlerts: on ? form.countdownAlerts.filter((x) => x !== d) : [...form.countdownAlerts, d].sort((a, b) => b - a) })}
                className={`rounded-full px-3 py-[5px] text-[13px] font-medium transition-colors ${on ? "bg-accent text-accent-ink" : "bg-sunken text-muted hover:text-ink"}`}
              >
                {d === 0 ? "On the day" : d === 1 ? "Day before" : `${d} days before`}
              </button>
            );
          })}
        </div>
      </Field>

      <NotificationsSection />
      <WidgetSection widgetKey={form.widgetKey ?? null} onKey={(widgetKey) => set({ widgetKey })} />
      <AccountSection />
    </Sheet>
  );
}

/** Light, dark or match the phone. Takes effect straight away and is kept on this device. */
function AppearanceSection() {
  const [theme, setLocal] = useState<Theme>(getTheme);
  return (
    <Field label="Appearance">
      <Segmented
        className="[&>button]:whitespace-nowrap"
        value={theme}
        onChange={(t) => {
          setLocal(t);
          setTheme(t);
        }}
        options={[
          { value: "system", label: "Match phone" },
          { value: "light", label: "Light" },
          { value: "dark", label: "Dark" },
        ]}
      />
    </Field>
  );
}

/** Home screen widget (via the free Scriptable app) showing now and next, which also adds tasks when tapped. */
function WidgetSection({ widgetKey, onKey }: { widgetKey: string | null; onKey: (key: string | null) => void }) {
  const [copied, setCopied] = useState<"script" | "link" | null>(null);
  const copy = async (what: "script" | "link", text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
      setTimeout(() => setCopied(null), 2500);
    } catch {
      setCopied(null);
    }
  };
  const makeKey = () => {
    const key = `${crypto.randomUUID()}${crypto.randomUUID()}`.replace(/-/g, "");
    onKey(key);
    saveSettings({ widgetKey: key });
    return key;
  };
  return (
    <>
      <h3 className="font-display mb-3 mt-7 text-[14px] font-semibold">Phone widget and quick add</h3>
      <Field
        label="Home screen widget"
        hint="Home and lock screen: what's on now with a live countdown, what's next, and today's progress. Uses the free Scriptable app from the App Store."
      >
        <div className="flex flex-wrap items-center gap-2">
          <button className={outlineButton} onClick={() => copy("script", widgetScript(window.location.origin, widgetKey ?? makeKey()))}>
            {copied === "script" ? "Copied" : "Copy widget script"}
          </button>
          {widgetKey && (
            <button
              className={ghostButton}
              onClick={() => {
                onKey(null);
                saveSettings({ widgetKey: null });
              }}
            >
              Turn off
            </button>
          )}
        </div>
        <ol className="mt-3 list-decimal space-y-1 pl-5 text-[13px] leading-relaxed text-ink-2">
          <li>Install Scriptable, open it, tap +, paste, and name it Planner.</li>
          <li>Hold the home screen, tap Edit, Add Widget, Scriptable, and pick small, medium or large.</li>
          <li>Hold the new widget, Edit Widget, Script: Planner. Tapping it opens the planner.</li>
          <li>Lock screen: hold the lock screen, Customise, Lock Screen, tap the widget row, add Scriptable (the wide one, the round one, or the line above the clock), tap it and pick Planner.</li>
          <li>To add a task, run Planner in Scriptable, or from Siri or the Action button.</li>
        </ol>
        <p className="mt-2 text-[12px] leading-relaxed text-muted">
          Say &quot;Hey Siri, Planner&quot; or set the Action button to the Planner script to add a task without opening anything. Turn off
          stops the old script working; copy it again to start a new one.
        </p>
      </Field>
    </>
  );
}

/** Bring routines in from a calendar file (.ics), e.g. one exported from Outlook or Google. */
function ImportSection({ onDone }: { onDone: () => void }) {
  const [preview, setPreview] = useState<{ drafts: RoutineDraft[]; locked: number; name: string } | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const read = async (file: File) => {
    const { routines } = routinesFromIcs(parseIcs(await file.text()));
    if (!routines.length) {
      setMessage("No repeating blocks found in that file.");
      return;
    }
    setMessage(null);
    setPreview({ drafts: routines, locked: routines.filter((r) => r.locked).length, name: file.name });
  };

  return (
    <Field label="Import routines from a calendar file">
      {!preview ? (
        <label className={`${outlineButton} cursor-pointer`}>
          Choose .ics file
          <input type="file" accept=".ics,text/calendar" className="hidden" onChange={(e) => e.target.files?.[0] && read(e.target.files[0])} />
        </label>
      ) : (
        <div className="rounded-[var(--radius-md)] bg-sunken p-3 text-[13px] text-ink-2">
          <p className="mb-2">
            <b className="font-medium text-ink">{preview.drafts.length} routines</b> in {preview.name}. {preview.locked} are locked (sleep,
            morning trading prep, cold calls). Breaks and meals give way to anything that needs the time.
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              className={primaryButton}
              onClick={() => {
                const { added, skipped } = importRoutines(preview.drafts);
                setPreview(null);
                setMessage(`Added ${added} routine${added === 1 ? "" : "s"}${skipped ? `, ${skipped} already there` : ""}. They're on your calendar for the next two weeks.`);
                if (added) setTimeout(onDone, 1800);
              }}
            >
              Import
            </button>
            <button type="button" className={ghostButton} onClick={() => setPreview(null)}>Cancel</button>
          </div>
        </div>
      )}
      {message && <p className="mt-2 text-[13px] text-muted">{message}</p>}
    </Field>
  );
}

function NotificationsSection() {
  const sync = useSync();
  const [on, setOn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    hasSubscription().then((v) => live && setOn(v));
    return () => {
      live = false;
    };
  }, []);

  let body: React.ReactNode;
  if (!cloudEnabled || !sync.session) {
    body = <p className="text-[13px] text-muted">Notifications start working once the app is online and you&apos;re signed in.</p>;
  } else if (isIOS() && !isStandalone()) {
    body = (
      <p className="text-[13px] leading-relaxed text-muted">
        On iPhone, first add the app to your home screen: tap <b className="text-ink">Share</b>, then{" "}
        <b className="text-ink">Add to Home Screen</b>. Open it from there and come back to this screen.
      </p>
    );
  } else if (!pushSupported()) {
    body = <p className="text-[13px] text-muted">This browser can&apos;t receive notifications.</p>;
  } else {
    body = (
      <div className="flex flex-wrap items-center gap-2">
        {on ? (
          <span className="text-[13px] font-medium text-accent">On for this device</span>
        ) : (
          <button
            className={primaryButton}
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              const error = await enablePush();
              setMessage(error);
              setOn(!error);
              setBusy(false);
            }}
          >
            Turn on notifications
          </button>
        )}
        {on && (
          <button
            className={outlineButton}
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setMessage(await sendTestPush());
              setBusy(false);
            }}
          >
            Send a test
          </button>
        )}
      </div>
    );
  }

  return (
    <Field label="Notifications">
      {body}
      {message && <p className="mt-2 text-[13px] text-muted">{message}</p>}
    </Field>
  );
}

function AccountSection() {
  const sync = useSync();
  if (!cloudEnabled) {
    return (
      <Field label="Account">
        <p className="text-[13px] text-muted">Not set up yet, so everything is saved on this device only.</p>
      </Field>
    );
  }
  if (!sync.session) return null;
  const label = { syncing: "Syncing...", synced: "Synced", offline: "Offline, will sync when back" }[sync.status as string];
  return (
    <Field label="Account">
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1 text-[13.5px]">
          <div className="truncate">{sync.session.user.email}</div>
          {label && <div className="text-[12px] text-muted">{label}</div>}
        </div>
        <button
          className={outlineButton}
          onClick={() => {
            if (confirm("Sign out? Your tasks stay saved online.")) signOut();
          }}
        >
          Sign out
        </button>
      </div>
    </Field>
  );
}
