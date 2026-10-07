import type { Config } from "@netlify/functions";
import { runReminders } from "../../src/server/send";

// Netlify runs this every minute on the live site and it sends any reminders that are due.
export default async function sendReminders() {
  const result = await runReminders();
  return Response.json(result);
}

export const config: Config = {
  schedule: "* * * * *",
};
