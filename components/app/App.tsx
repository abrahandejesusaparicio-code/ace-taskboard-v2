"use client";

import { memo, useDeferredValue, useEffect, useLayoutEffect, useState } from "react";
import { Gate } from "@/components/login/Gate";
import { keepHistoryMarks } from "@/components/ui";
import { ToastProvider } from "@/components/ui/toast";
import Overview from "@/components/overview/Overview";
import TaskEditor from "@/components/tasks/TaskEditor";
import { catchFiles } from "@/lib/dropped";
import { followTouch } from "@/lib/motion";
import { followSystemBars, openLinksOutside } from "@/lib/native";
import { PrefsProvider } from "@/lib/prefs";
import { useRoute, VIEWS, type Route } from "@/lib/route";
import { Boundary } from "./Boundary";
import { bringScreens, later } from "./later";
import { Shell } from "./Shell";
import { JustUpdated, Updates } from "./Update";
import { AppProvider } from "./state";
import { UiProvider } from "./ui-state";

const Tasks = later(() => import("@/components/tasks/Tasks"));
const Subjects = later(() => import("@/components/subjects/Subjects"));
const SubjectDetail = later(() => import("@/components/subjects/SubjectDetail"));
const Simulator = later(() => import("@/components/simulator/Simulator"));
const Calendar = later(() => import("@/components/calendar/Calendar"));
const Series = later(() => import("@/components/series/SeriesView"));
const Settings = later(() => import("@/components/settings/Settings"));
const AssignmentPanel = later(() => import("@/components/assignment/AssignmentPanel"));
const FolderSetup = later(() => import("@/components/folders/FolderSetup"));

const Screen = memo(function Screen({ view, id, sub }: Route) {
  switch (view) {
    case "tasks": return <Tasks tab={id} />;
    case "subjects": return id ? <SubjectDetail key={id} id={id} /> : <Subjects />;
    case "simulator": return <Simulator id={id} focus={sub} />;
    case "calendar": return <Calendar tab={id} />;
    case "series": return <Series />;
    case "settings": return <Settings id={id} />;
    default: return <Overview />;
  }
});

/** Each screen comes in from the side it is on in the menu: what is further along, or inside something, from the right. */
function Screens() {
  // The menu answers the finger at once, and the screen follows when it is drawn.
  const { view, id, sub } = useDeferredValue(useRoute());
  const at = { key: view === "subjects" ? `${view}${id ?? ""}` : view, place: VIEWS.indexOf(view) + (view === "subjects" && id ? 0.5 : 0) };
  const [on, setOn] = useState({ ...at, from: "animate-rise" });
  if (on.key !== at.key) setOn({ ...at, from: at.place > on.place ? "animate-ahead" : "animate-back" });
  useLayoutEffect(() => { window.scrollTo(0, 0); }, [view, id]); // a new screen starts at the top
  return <div key={at.key} className={on.from}><Boundary><Screen view={view} id={id} sub={sub} /></Boundary></div>;
}

/** `onReady` tells that there is something to look at, so the entry animation can give way. */
export default function App({ onReady }: { onReady: () => void }) {
  useLayoutEffect(followSystemBars, []);
  useEffect(openLinksOutside, []);
  useEffect(followTouch, []);
  useEffect(catchFiles, []);
  useEffect(() => {
    keepHistoryMarks();
    const id = setTimeout(bringScreens, 2000); // once the entry animation is over
    return () => clearTimeout(id);
  }, []);
  return (
    <PrefsProvider>
      <Gate onReady={onReady}>
        <UiProvider>
          <ToastProvider>
            <AppProvider>
              <Shell><Screens /></Shell>
              <AssignmentPanel />
              <TaskEditor />
              <FolderSetup />
              <JustUpdated />
            </AppProvider>
          </ToastProvider>
        </UiProvider>
      </Gate>
      <Updates />
    </PrefsProvider>
  );
}
