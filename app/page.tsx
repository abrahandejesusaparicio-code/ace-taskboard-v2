"use client";

import dynamic from "next/dynamic";
import { useCallback, useState } from "react";
import LaunchAnimation from "@/components/LaunchAnimation";

// Everything on screen comes from this device's storage, so there is nothing for a server
// to render: the app starts in the browser.
const App = dynamic(() => import("@/components/app/App"), { ssr: false });

export default function Page() {
  const [ready, setReady] = useState(false);
  return (
    <>
      <App onReady={useCallback(() => setReady(true), [])} />
      <LaunchAnimation ready={ready} />
    </>
  );
}
