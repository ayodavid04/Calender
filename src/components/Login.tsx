"use client";

import { useState } from "react";
import { signIn, signUp } from "@/lib/sync";
import { Icon } from "./Icon";
import { Field, inputClass, primaryButton } from "./Sheet";

export function Login() {
  const [mode, setMode] = useState<"in" | "up">("in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "error" | "info"; text: string } | null>(null);

  const submit = async () => {
    if (!email || password.length < 8) {
      setMessage({ tone: "error", text: "Enter your email and a password of at least 8 characters." });
      return;
    }
    setBusy(true);
    setMessage(null);
    if (mode === "in") {
      const error = await signIn(email, password);
      if (error) setMessage({ tone: "error", text: error });
    } else {
      const { error, needsConfirm } = await signUp(email, password);
      if (error) setMessage({ tone: "error", text: error });
      else if (needsConfirm) {
        setMessage({ tone: "info", text: "Check your email and tap the confirmation link, then come back here and sign in." });
        setMode("in");
      }
    }
    setBusy(false);
  };

  return (
    <div className="flex min-h-dvh items-center justify-center px-5">
      <form
        className="w-full max-w-sm"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <div className="mb-6 flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-accent text-white">
            <Icon name="calendar" size={22} />
          </span>
          <div>
            <h1 className="text-xl font-semibold">Planner</h1>
            <p className="text-sm text-muted">{mode === "in" ? "Sign in to see your tasks" : "Create your account"}</p>
          </div>
        </div>

        <Field label="Email">
          <input className={inputClass} type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label="Password">
          <input
            className={inputClass}
            type="password"
            autoComplete={mode === "in" ? "current-password" : "new-password"}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </Field>

        {message && (
          <p className={`mb-4 text-sm ${message.tone === "error" ? "text-danger" : "text-muted"}`}>{message.text}</p>
        )}

        <button className={`${primaryButton} w-full py-2.5`} disabled={busy}>
          {busy ? "One moment..." : mode === "in" ? "Sign in" : "Create account"}
        </button>
        <button
          type="button"
          className="mt-3 w-full text-center text-sm text-muted hover:text-ink"
          onClick={() => {
            setMode(mode === "in" ? "up" : "in");
            setMessage(null);
          }}
        >
          {mode === "in" ? "First time? Create your account" : "Already have an account? Sign in"}
        </button>
      </form>
    </div>
  );
}
