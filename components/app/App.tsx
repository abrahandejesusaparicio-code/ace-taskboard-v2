"use client";

import { useEffect } from "react";
import { keepHistoryMarks } from "@/components/ui";
import { ToastProvider } from "@/components/ui/toast";
import Overview from "@/components/overview/Overview";
import TaskEditor from "@/components/tasks/TaskEditor";
import { PrefsProvider } from "@/lib/prefs";
import { useRoute } from "@/lib/route";
import { Boundary } from "./Boundary";
import { bringScreens, later } from "./later";
import { Shell } from "./Shell";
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

function Screen() {
  const { view, id, sub } = useRoute();
  switch (view) {
    case "tasks": return <Tasks tab={id} />;
    case "subjects": return id ? <SubjectDetail key={id} id={id} /> : <Subjects />;
    case "simulator": return <Simulator id={id} focus={sub} />;
    case "calendar": return <Calendar tab={id} />;
    case "series": return <Series />;
    case "settings": return <Settings />;
    default: return <Overview />;
  }
}

function Screens() {
  const { view, id } = useRoute();
  return <div key={view === "subjects" ? `${view}${id ?? ""}` : view} className="animate-rise"><Boundary><Screen /></Boundary></div>;
}

/** `onReady` tells that the first screen is there, so the entry animation can give way. */
export default function App({ onReady }: { onReady: () => void }) {
  useEffect(() => {
    keepHistoryMarks();
    onReady();
    const id = setTimeout(bringScreens, 2000); // once the entry animation is over
    return () => clearTimeout(id);
  }, [onReady]);
  return (
    <PrefsProvider>
      <UiProvider>
        <ToastProvider>
          <AppProvider>
            <Shell><Screens /></Shell>
            <AssignmentPanel />
            <TaskEditor />
            <FolderSetup />
          </AppProvider>
        </ToastProvider>
      </UiProvider>
    </PrefsProvider>
  );
}
