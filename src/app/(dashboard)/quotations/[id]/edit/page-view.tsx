"use client";

import { Suspense } from "react";
import { QuotationBuilder } from "@/components/sales/quotation-builder";

export function EditQuotationView({ id }: { id: string }) {
  return <Suspense><QuotationBuilder editId={id} /></Suspense>;
}
