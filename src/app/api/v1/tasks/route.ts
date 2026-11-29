import { route } from "@/lib/api/handler";
import { created, ok } from "@/lib/api/response";
import { createTask, listTasks, taskCreate, taskListQuery } from "@/modules/tasks/task.service";

export const GET = route({
  permission: "tasks.task.read",
  query: taskListQuery,
  handler: async ({ ctx, scope, query }) => {
    const { rows, meta } = await listTasks(ctx, scope!, query);
    return ok(rows, { meta });
  },
});

export const POST = route({
  permission: "tasks.task.manage",
  body: taskCreate,
  handler: async ({ ctx, body }) => created(await createTask(ctx, body), "Task created"),
});
