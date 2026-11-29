import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { assertObjectId } from "@/lib/api/pagination";
import { completeTask } from "@/modules/tasks/task.service";

/** The assignee can always complete their own task (no role permission needed); anyone else needs tasks.task.manage. Enforced in completeTask. */
export const POST = route({
  permission: null,
  handler: async ({ ctx, params }) => ok(await completeTask(ctx, assertObjectId(params.id).toString()), { message: "Task completed" }),
});
