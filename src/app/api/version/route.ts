// Which build is live. The app compares it with its own and reloads when a newer one is out.
export function GET() {
  return Response.json({ build: process.env.NEXT_PUBLIC_BUILD ?? "" }, { headers: { "Cache-Control": "no-store" } });
}
