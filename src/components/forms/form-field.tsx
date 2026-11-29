"use client";

import type { ReactNode } from "react";
import type { FieldError } from "react-hook-form";
import { Label } from "@/components/ui/label";
import { ApiError } from "@/lib/api/client";
import type { FieldValues, Path, UseFormSetError } from "react-hook-form";

/** Label + control + error text, wired for accessibility. Use with RHF `register`. */
export function FormField({ label, htmlFor, error, hint, required, children }: { label: string; htmlFor: string; error?: FieldError | { message?: string }; hint?: string; required?: boolean; children: ReactNode }) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={htmlFor}>
        {label}
        {required && <span aria-hidden className="text-destructive"> *</span>}
      </Label>
      {children}
      {hint && !error && <p className="text-xs text-muted-foreground">{hint}</p>}
      {error?.message && (
        <p id={`${htmlFor}-error`} role="alert" className="text-xs text-destructive">
          {error.message}
        </p>
      )}
    </div>
  );
}

/** Maps a server VALIDATION_ERROR back onto the matching form fields. Returns true if anything was mapped. */
export function applyServerErrors<T extends FieldValues>(e: unknown, setError: UseFormSetError<T>): boolean {
  if (!(e instanceof ApiError) || !e.fieldErrors.length) return false;
  for (const fe of e.fieldErrors) setError(fe.field as Path<T>, { message: fe.message });
  return true;
}
