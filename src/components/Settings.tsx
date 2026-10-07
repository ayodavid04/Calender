"use client";

import { useEffect, useState } from "react";
import { saveSettings, useAppState } from "@/lib/store";
import { cloudEnabled, signOut, useSync } from "@/lib/sync";
import { enablePush, hasSubscription, isIOS, isStandalone, pushSupported, sendTestPush } from "@/lib/push";
import type { Settings } from "@/lib/types";
import { Field, Sheet, ghostButton, inputClass, primaryButton } from "./Sheet";

const smallSelect = "rounded-lg border border-line bg-surface px-2 py-1 text-ink outline-none focus:border-accent";

export const REMINDER_CHOICES = [
  { m: 60, label: "1 hour" },
  { m: 30, label: "30 min" },
  { m: 15, label: "15 min" },
  { m: 5, label: "5 min" },
  { m: 0, label: "At start" },
];

export function ReminderChips({ value, onChange }: { value: number[]; onChange: (v: number[]) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {REMINDER_CHOICES.map(({ m, label }) => {
        const on = value.includes(m);
        return (
          <button
            type="button"
            key={m}
            aria-pressed={on}
            onClick={() => onChange(on ? value.filter((x) => x !== m) : [...value, m].sort((a, b) => b - a))}
            className={`rounded-full px-3 py-1.5 text-sm font-medium ${on ? "bg-accent text-white" : "bg-surface-2 text-muted"}`}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}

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
      <Field label="Normal working hours">
        <div className="flex items-center gap-2">
          <input type="time" step={900} className={inputClass} value={form.dayStart} onChange={(e) => e.target.value && set({ dayStart: e.target.value })} />
          <span className="text-sm text-muted">to</span>
          <input type="time" step={900} className={inputClass} value={form.dayEnd} onChange={(e) => e.target.value && set({ dayEnd: e.target.value })} />
        </div>
        <p className="mt-2 text-xs leading-relaxed text-muted">
          When something clashes or you miss a task, the app only moves it into these hours. A list can have its own hours instead.
        </p>
      </Field>

      <Field label="Remind me before timed tasks">
        <ReminderChips value={form.reminders} onChange={(reminders) => set({ reminders })} />
        <p className="mt-2 text-xs text-muted">You can change these for a single task in the task itself.</p>
      </Field>

      <Field label="Did you do it?">
        <label className="mb-2 flex items-center gap-2 text-sm">
          <input type="checkbox" className="h-4 w-4 accent-[var(--accent)]" checked={form.askAfter} onChange={(e) => set({ askAfter: e.target.checked })} />
          Ask when a flexible task&apos;s time ends
        </label>
        {form.askAfter && (
          <div className="flex flex-wrap items-center gap-2 text-sm">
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

      <NotificationsSection />
      <AccountSection />
    </Sheet>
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
    body = <p className="text-sm text-muted">Notifications start working once the app is online and you&apos;re signed in.</p>;
  } else if (isIOS() && !isStandalone()) {
    body = (
      <p className="text-sm leading-relaxed text-muted">
        On iPhone, first add the app to your home screen: tap <b className="text-ink">Share</b>, then{" "}
        <b className="text-ink">Add to Home Screen</b>. Open it from there and come back to this screen.
      </p>
    );
  } else if (!pushSupported()) {
    body = <p className="text-sm text-muted">This browser can&apos;t receive notifications.</p>;
  } else {
    body = (
      <div className="flex flex-wrap items-center gap-2">
        {on ? (
          <span className="text-sm font-medium text-accent">On for this device</span>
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
            className={`${ghostButton} border border-line`}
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
      {message && <p className="mt-2 text-sm text-muted">{message}</p>}
    </Field>
  );
}

function AccountSection() {
  const sync = useSync();
  if (!cloudEnabled) {
    return (
      <Field label="Account">
        <p className="text-sm text-muted">Not set up yet, so everything is saved on this device only.</p>
      </Field>
    );
  }
  if (!sync.session) return null;
  const label = { syncing: "Syncing...", synced: "Synced", offline: "Offline, will sync when back" }[sync.status as string];
  return (
    <Field label="Account">
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1 text-sm">
          <div className="truncate">{sync.session.user.email}</div>
          {label && <div className="text-xs text-muted">{label}</div>}
        </div>
        <button
          className={`${ghostButton} border border-line`}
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
