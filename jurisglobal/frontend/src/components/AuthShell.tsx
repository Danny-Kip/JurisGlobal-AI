import { VerificationBadge } from "./VerificationBadge";
import Link from "next/link";

export function AuthShell({
  title,
  subtitle,
  children,
  authMode,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  authMode?: "login" | "register";
}) {
  return (
    <main className="grid min-h-screen md:grid-cols-[1.1fr_1fr]">
      <section className="flex flex-col justify-between bg-navy-900 px-8 py-10 text-white md:px-14 md:py-14">
        <div className="flex items-center gap-3">
          <span className="h-8 w-1 bg-gold-500" aria-hidden />
          <span className="font-serif text-xl tracking-wide">JurisGlobal AI</span>
        </div>

        <div className="my-10 max-w-md md:my-0">
          <h1 className="font-serif text-3xl leading-tight md:text-4xl">
            Criminal law research you can check.
          </h1>
          <p className="mt-4 text-[15px] leading-relaxed text-white/75">
            Every statute, judgment and citation carries a verification label,
            so you can see what the system confirmed against an authoritative
            source and what it could not.
          </p>
          <div className="mt-6 flex flex-wrap gap-2">
            <VerificationBadge status="verified" />
            <VerificationBadge status="partial" />
            <VerificationBadge status="unverified" />
          </div>
        </div>

        <p className="hidden text-sm text-white/55 md:block">
          Research and decision support only. Findings and judgments always rest
          with the legal professional.
        </p>
      </section>

      <section className="flex items-center justify-center bg-white px-6 py-10">
        <div className="w-full max-w-sm">
          {authMode && (
            <nav
              aria-label="Account access"
              className="mb-6 grid grid-cols-2 rounded-md bg-mist-100 p-1"
            >
              <Link
                href="/login"
                aria-current={authMode === "login" ? "page" : undefined}
                className={
                  authMode === "login"
                    ? "rounded-md bg-white px-3 py-2 text-center text-sm font-medium text-navy-900 shadow-sm"
                    : "rounded-md px-3 py-2 text-center text-sm font-medium text-slate-600 hover:text-navy-900"
                }
              >
                Login
              </Link>
              <Link
                href="/register"
                aria-current={authMode === "register" ? "page" : undefined}
                className={
                  authMode === "register"
                    ? "rounded-md bg-white px-3 py-2 text-center text-sm font-medium text-navy-900 shadow-sm"
                    : "rounded-md px-3 py-2 text-center text-sm font-medium text-slate-600 hover:text-navy-900"
                }
              >
                Register
              </Link>
            </nav>
          )}
          <h2 className="font-serif text-2xl text-navy-900">{title}</h2>
          {subtitle && (
            <p className="mt-1.5 text-sm text-slate-600">{subtitle}</p>
          )}
          <div className="mt-6">{children}</div>
        </div>
      </section>
    </main>
  );
}