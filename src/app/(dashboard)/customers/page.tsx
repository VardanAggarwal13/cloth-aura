import { load, toListInitial } from "@/lib/server/load";
import { customerListQuery } from "@/modules/customers/customer.schema";
import { listCustomers } from "@/modules/customers/customer.service";
import { CustomersPage } from "./customers-view";

// Server Component: the first page of data is read straight from the service layer (same permission + scope rules as the API).
export default async function Page() {
  const initial = toListInitial(await load("customers.customer.read", (ctx, scope) => listCustomers(ctx, scope, customerListQuery.parse({}))));
  return <CustomersPage initial={initial} />;
}

// Personal, permission-scoped page: it always waits for the signed-in user on the server, so Next.js dev
// should not warn about it being "instant" (the insight badge). Browser-side pages cannot export this setting.
export const instant = false;
