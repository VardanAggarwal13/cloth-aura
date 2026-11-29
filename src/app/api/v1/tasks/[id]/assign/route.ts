import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { assertObjectId } from "@/lib/api/pagination";
import { z } from "zod";
import { objectId } from "@/lib/api/pagination";
import { assignTask } from "@/modules/tasks/task.service";

export const POST = route({
  permission: "tasks.task.manage",
  body: z.object({ assignedTo: objectId }),
  handler: async ({ ctx, scope, params, body }) => ok(await assignTask(ctx, scope!, assertObjectId(params.id).toString(), body.assignedTo), { message: "Task reassigned" }),
});
