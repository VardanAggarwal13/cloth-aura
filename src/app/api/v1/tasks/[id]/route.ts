import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { assertObjectId } from "@/lib/api/pagination";
import { deleteTask, getTask, taskPatch, updateTask } from "@/modules/tasks/task.service";

export const GET = route({
  permission: "tasks.task.read",
  handler: async ({ ctx, scope, params }) => ok(await getTask(ctx, scope!, assertObjectId(params.id).toString())),
});

export const PATCH = route({
  permission: "tasks.task.manage",
  body: taskPatch,
  handler: async ({ ctx, scope, params, body }) => ok(await updateTask(ctx, scope!, assertObjectId(params.id).toString(), body), { message: "Task updated" }),
});

export const DELETE = route({
  permission: "tasks.task.manage",
  handler: async ({ ctx, scope, params }) => ok(await deleteTask(ctx, scope!, assertObjectId(params.id).toString()), { message: "Task deleted" }),
});
