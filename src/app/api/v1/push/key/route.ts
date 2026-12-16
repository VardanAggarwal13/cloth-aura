import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { vapidPublicKey } from "@/modules/push/push.service";

/** The public key the browser needs to subscribe. Any signed-in employee. */
export const GET = route({ permission: null, handler: async () => ok({ publicKey: vapidPublicKey() }) });
