"use client";

import type { Route } from "next";
import Image from "next/image";
import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { CircleAlert, Eye, EyeOff, Loader2, Lock, Mail } from "lucide-react";
import { HangerMark } from "@/components/common/brand-logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FormField } from "@/components/forms/form-field";
import { authClient } from "@/lib/auth/auth-client";

const schema = z.object({
  email: z
    .string()
    .trim()
    .min(1, "Enter your email address")
    .max(254, "That email address is too long")
    .email("Enter a valid email address, like name@company.com"),
  password: z.string().min(1, "Enter your password").max(128, "That password is too long"),
});
type Values = z.infer<typeof schema>;

function LoginForm() {
  const params = useSearchParams();
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  const expired = params.get("expired") === "1";
  const deactivated = params.get("deactivated") === "1";

  // A rejected session cookie is cleared here so the next sign-in starts clean.
  useEffect(() => {
    if (expired || deactivated) authClient.signOut().catch(() => undefined);
  }, [expired, deactivated]);

  const {
    register,
    handleSubmit,
    setValue,
    setFocus,
    formState: { errors, isSubmitting },
  } = useForm<Values>({ resolver: zodResolver(schema), mode: "onTouched", defaultValues: { email: "", password: "" } });

  async function onSubmit(values: Values) {
    setFormError(null);
    try {
      const { error } = await authClient.signIn.email(values);
      if (error) {
        setFormError(error.status === 429 ? "Too many attempts. Please wait a minute and try again." : "Incorrect email or password.");
        // Clear the wrong password and put the cursor back there, so the next try is one step.
        setValue("password", "");
        setFocus("password");
        return;
      }
    } catch {
      setFormError("Could not reach the server. Check your internet connection and try again.");
      return;
    }
    const next = params.get("next");
    // Only same-site relative paths, to avoid open redirects.
    router.replace((next && next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard") as Route);
    router.refresh();
  }

  const passwordField = register("password");
  const detectCaps = (e: React.KeyboardEvent<HTMLInputElement>) => setCapsLock(e.getModifierState("CapsLock"));

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="grid gap-5">
      {deactivated && (
        <p role="alert" className="flex items-start gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
          <CircleAlert className="mt-0.5 size-4 shrink-0" /> This account has been switched off. Please ask your administrator to turn it back on.
        </p>
      )}
      {expired && (
        <p role="status" className="flex items-start gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
          <CircleAlert className="mt-0.5 size-4 shrink-0" /> Your session has ended. Please sign in again.
        </p>
      )}

      <FormField label="Email address" htmlFor="email" error={errors.email}>
        <div className="relative">
          <Mail aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            id="email"
            type="email"
            inputMode="email"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="name@company.com"
            aria-invalid={!!errors.email}
            aria-describedby={errors.email ? "email-error" : undefined}
            className="h-11 rounded-xl pl-10"
            {...register("email")}
          />
        </div>
      </FormField>

      <FormField label="Password" htmlFor="password" error={errors.password}>
        <div className="relative">
          <Lock aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            id="password"
            type={showPassword ? "text" : "password"}
            autoComplete="current-password"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="Enter your password"
            aria-invalid={!!errors.password}
            aria-describedby={errors.password ? "password-error" : capsLock ? "password-caps" : undefined}
            className="h-11 rounded-xl pl-10 pr-12"
            {...passwordField}
            onKeyUp={detectCaps}
            onKeyDown={detectCaps}
            onBlur={(e) => { setCapsLock(false); passwordField.onBlur(e); }}
          />
          <button
            type="button"
            onClick={() => setShowPassword((v) => !v)}
            aria-label={showPassword ? "Hide password" : "Show password"}
            aria-pressed={showPassword}
            className="absolute right-1.5 top-1/2 grid size-9 -translate-y-1/2 place-items-center rounded-lg text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            {showPassword ? <EyeOff className="size-[18px]" /> : <Eye className="size-[18px]" />}
          </button>
        </div>
        {capsLock && !errors.password && <p id="password-caps" className="text-xs text-amber-700 dark:text-amber-300">Caps Lock is on.</p>}
      </FormField>

      {formError && (
        <p role="alert" className="flex items-start gap-2 rounded-xl bg-destructive/10 p-3 text-sm text-destructive">
          <CircleAlert className="mt-0.5 size-4 shrink-0" /> {formError}
        </p>
      )}

      <Button type="submit" disabled={isSubmitting} className="h-11 w-full rounded-xl text-base">
        {isSubmitting && <Loader2 className="animate-spin" />} {isSubmitting ? "Signing in…" : "Sign in"}
      </Button>
    </form>
  );
}

const HIGHLIGHTS = ["Customers", "Orders & payments", "Follow-ups", "Team attendance"];

/** Photo: "Clothes racks in a boutique" by Arina Krasnikova on Pexels (free to use). Replace public/images/login-boutique.jpg with your own showroom photo any time. */
const PHOTO = "/images/login-boutique.jpg";

export default function LoginPage() {
  return (
    <main className="grid min-h-dvh bg-background lg:grid-cols-[1.05fr_1fr]">
      {/* Photo panel: large screens only. Phones and tablets get the compact band below instead. */}
      <aside className="relative hidden min-h-dvh overflow-hidden bg-gradient-to-br from-violet-800 to-indigo-950 text-white lg:block">
        <Image src={PHOTO} alt="" fill sizes="(min-width: 1024px) 52vw, 1px"  loading="eager" className="object-cover object-[55%_45%]" />
        {/* Brand tint, plus a darker base so the text stays easy to read on any photo */}
        <div aria-hidden className="absolute inset-0 bg-violet-950/35" />
        <div aria-hidden className="absolute inset-0 bg-gradient-to-t from-violet-950/95 via-violet-950/45 to-violet-950/30" />

        <div className="relative z-10 flex min-h-dvh flex-col justify-between p-10 xl:p-14">
          <div className="flex items-center gap-3">
            <span className="grid size-12 place-items-center rounded-2xl bg-white/15 ring-1 ring-white/30 backdrop-blur-md"><HangerMark className="size-8 text-white" /></span>
            <div className="leading-tight"><p className="text-2xl font-semibold tracking-tight">Cloth-Aura</p><p className="text-sm text-white/75">Showroom CRM</p></div>
          </div>

          <div className="max-w-xl">
            <h2 className="text-balance text-4xl font-semibold leading-[1.12] tracking-tight xl:text-5xl">Run your showroom with clarity.</h2>
            <p className="mt-4 max-w-md text-lg text-white/80">One calm place for your customers, orders, payments and team.</p>
            <ul className="mt-7 flex flex-wrap gap-2">
              {HIGHLIGHTS.map((h) => (
                <li key={h} className="rounded-full bg-white/12 px-3.5 py-1.5 text-sm font-medium text-white/90 ring-1 ring-white/25 backdrop-blur-md">{h}</li>
              ))}
            </ul>
            <p className="mt-10 text-xs text-white/55">© Cloth-Aura. Private to your team. Photo by Arina Krasnikova on Pexels.</p>
          </div>
        </div>
      </aside>

      <section className="flex min-w-0 flex-col">
        {/* Compact photo band for phones and tablets */}
        <header className="relative overflow-hidden bg-gradient-to-br from-violet-800 to-indigo-950 px-6 pb-14 pt-8 text-white sm:px-10 md:pb-24 md:pt-14 lg:hidden">
          <Image src={PHOTO} alt="" fill sizes="(max-width: 1023px) 100vw, 1px"  loading="eager" className="object-cover object-[50%_38%]" />
          <div aria-hidden className="absolute inset-0 bg-gradient-to-b from-violet-950/70 via-violet-950/65 to-violet-950/85" />
          <div className="relative mx-auto flex w-full max-w-md items-center gap-3">
            <span className="grid size-11 place-items-center rounded-2xl bg-white/15 ring-1 ring-white/30 backdrop-blur-md"><HangerMark className="size-7 text-white" /></span>
            <div className="leading-tight"><p className="text-xl font-semibold tracking-tight">Cloth-Aura</p><p className="text-sm text-white/75">Showroom CRM</p></div>
          </div>
          <p className="relative mx-auto mt-8 hidden w-full max-w-md text-balance text-3xl font-semibold leading-tight tracking-tight md:block">Run your showroom with clarity.</p>
        </header>

        <div className="flex flex-1 items-start justify-center px-4 pb-10 sm:px-8 lg:items-center lg:px-10 lg:py-12">
          <div className="relative z-10 -mt-9 w-full max-w-md rounded-3xl border bg-card p-6 shadow-[0_12px_40px_rgb(80_60_160/0.14)] sm:p-8 md:-mt-14 lg:mt-0 lg:border-0 lg:bg-transparent lg:p-0 lg:shadow-none">
            <div className="mb-7">
              <h1 className="text-2xl font-semibold tracking-tight sm:text-[1.75rem]">Welcome back</h1>
              <p className="mt-1.5 text-sm text-muted-foreground">Sign in to your Cloth-Aura account to continue.</p>
            </div>
            <Suspense>
              <LoginForm />
            </Suspense>
            <p className="mt-6 text-center text-xs leading-relaxed text-muted-foreground lg:text-left">Accounts are created by your administrator. Forgot your password? Ask them to reset it.</p>
          </div>
        </div>
      </section>
    </main>
  );
}
