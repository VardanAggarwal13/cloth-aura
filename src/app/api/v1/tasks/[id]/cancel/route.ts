import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { assertObjectId } from "@/lib/api/pagination";
import { cancelTask } from "@/modules/tasks/task.service";

export const POST = route({
  permission: "tasks.task.manage",
  handler: async ({ ctx, scope, params }) => ok(await cancelTask(ctx, scope!, assertObjectId(params.id).toString()), { message: "Task cancelled" }),
});
