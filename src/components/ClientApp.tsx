"use client";

import dynamic from "next/dynamic";

// Everything lives in this browser's storage for now, so render on the client only.
const App = dynamic(() => import("./App"), { ssr: false });

export default function ClientApp() {
  return <App />;
}
