import { requireObjectId } from "@/lib/server/load";
import { EditOrderView } from "./page-view";

// Editing a draft order. The API refuses anything that is not a draft, and the builder shows that message.
export default async function Page({ params }: PageProps<"/orders/[id]/edit">) {
  const id = requireObjectId((await params).id);
  return <EditOrderView id={id} />;
}

// Personal, permission-scoped page: it always waits for the signed-in user on the server.
export const instant = false;
