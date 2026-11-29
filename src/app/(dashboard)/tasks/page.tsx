import { load, toListInitial } from "@/lib/server/load";
import { listTasks, taskListQuery } from "@/modules/tasks/task.service";
import type { ComponentProps } from "react";
import { TasksPage } from "./tasks-view";

// Server Component: the first page of data is read straight from the service layer (same permission + scope rules as the API).
export default async function Page() {
  const initial = toListInitial(await load("tasks.task.read", (ctx, scope) => listTasks(ctx, scope, taskListQuery.parse({ sortBy: "dueAt" }))));
  return <TasksPage initial={initial as ComponentProps<typeof TasksPage>["initial"]} />;
}

// Personal, permission-scoped page: it always waits for the signed-in user on the server, so Next.js dev
// should not warn about it being "instant" (the insight badge). Browser-side pages cannot export this setting.
export const instant = false;
