// Set a new planner password, typed by David on the laptop. Nothing is shown on screen or saved anywhere:
// the password is hashed here (same scrypt as src/server/auth.ts) and only the hash goes to the planner API.
// Devices already signed in stay signed in.
//
//   npx -y tsx C:/dev/planner/scripts/reset-password.mts

import { randomBytes, scrypt as scryptCb } from "node:crypto";
import { readFileSync } from "node:fs";
import { promisify } from "node:util";

const root = "C:/dev/planner";
const env = Object.fromEntries(
  readFileSync(`${root}/.env.local`, "utf8")
    .split(/\r?\n/)
    .filter((l) => l.includes("=") && !l.trim().startsWith("#"))
    .map((l) => [l.slice(0, l.indexOf("=")).trim(), l.slice(l.indexOf("=") + 1).trim().replace(/^"|"$/g, "")]),
);

async function svc<T>(path: string, body: unknown = {}): Promise<T> {
  const res = await fetch(`${env.PLANNER_API_URL}/svc/${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-svc-secret": env.PLANNER_SVC_SECRET },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`planner API ${res.status}`);
  return (await res.json()) as T;
}

/** Reads a line without echoing it. */
function hidden(prompt: string): Promise<string> {
  return new Promise((resolve) => {
    process.stdout.write(prompt);
    const stdin = process.stdin;
    stdin.setRawMode?.(true);
    stdin.resume();
    stdin.setEncoding("utf8");
    let text = "";
    const onData = (ch: string) => {
      for (const c of ch) {
        if (c === "\r" || c === "\n") {
          stdin.setRawMode?.(false);
          stdin.pause();
          stdin.off("data", onData);
          process.stdout.write("\n");
          resolve(text);
          return;
        }
        if (c === "\u0003") process.exit(1); // Ctrl+C
        if (c === "\u0008" || c === "\u007f") text = text.slice(0, -1);
        else text += c;
      }
    };
    stdin.on("data", onData);
  });
}

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;

async function main() {
  const email = "davidoduola1@outlook.com";
  const user = await svc<{ id: string } | null>("user-by-email", { email });
  if (!user) throw new Error(`No planner account for ${email}`);
  console.log(`New password for the planner account ${email}`);
  const a = await hidden("New password (8 or more characters): ");
  if (a.length < 8) throw new Error("Too short. Nothing changed.");
  const b = await hidden("Type it again: ");
  if (a !== b) throw new Error("They don't match. Nothing changed.");
  const salt = randomBytes(16);
  const key = await scrypt(a, salt, 64);
  await svc("set-password", { email, pw_hash: `scrypt$${salt.toString("base64")}$${key.toString("base64")}` });
  console.log("Done. Sign in on your phone with that email and the new password.");
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
