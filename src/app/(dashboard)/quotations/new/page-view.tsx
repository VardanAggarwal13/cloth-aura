"use client";

import { Suspense } from "react";
import { QuotationBuilder } from "@/components/sales/quotation-builder";

export default function NewQuotationPage() {
  return <Suspense><QuotationBuilder /></Suspense>;
}
