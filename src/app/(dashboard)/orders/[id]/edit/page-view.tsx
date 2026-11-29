"use client";

import { Suspense } from "react";
import { OrderBuilder } from "../../new/page-view";

export function EditOrderView({ id }: { id: string }) {
  return <Suspense><OrderBuilder editId={id} /></Suspense>;
}
