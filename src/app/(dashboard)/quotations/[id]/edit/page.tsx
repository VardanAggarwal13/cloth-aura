import { requireObjectId } from "@/lib/server/load";
import { EditQuotationView } from "./page-view";

// Editing a draft quotation. The API refuses anything that is not a draft, and the builder shows that message.
export default async function Page({ params }: PageProps<"/quotations/[id]/edit">) {
  const id = requireObjectId((await params).id);
  return <EditQuotationView id={id} />;
}

// Personal, permission-scoped page: it always waits for the signed-in user on the server.
export const instant = false;
