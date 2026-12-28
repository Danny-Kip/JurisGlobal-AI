"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { useAuth } from "@/lib/auth";
import { ADMIN_ITEMS, NAV_ITEMS, allowed, type NavItem } from "@/lib/nav";
import { ROLE_LABELS } from "@/lib/types";

function NavList({
  items,
  onNavigate,
}: {
  items: NavItem[];
  onNavigate: () => void;
}) {
  const pathname = usePathname();
  return (
    <ul className="space-y-0.5">
      {items.map((item) => {
        const active = pathname === item.href;
        const base =
          "flex items-center justify-between rounded-md px-3 py-2 text-[15px]";

        // Modules that are not built yet are shown but cannot be opened.
        if (!item.ready) {
          return (
            <li key={item.href}>
              <span
                aria-disabled="true"
                className={`${base} cursor-not-allowed text-white/40`}
              >
                {item.label}
                <span className="text-xs">Phase {item.phase}</span>
              </span>
            </li>
          );
        }

        return (
          <li key={item.href}>
            <Link
              href={item.href}
              onClick={onNavigate}
              aria-current={active ? "page" : undefined}
              className={`${base} ${
                active
                  ? "border-l-2 border-gold-500 bg-navy-800 text-white"
                  : "text-white/85 hover:bg-navy-800"
              }`}
            >
              {item.label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

export function Shell({ children }: { children: React.ReactNode }) {
  const { user, signOut } = useAuth();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  if (!user) return null;

  const main = allowed(NAV_ITEMS, user.permissions);
  const admin = allowed(ADMIN_ITEMS, user.permissions);

  const nav = (
    <nav aria-label="Main" className="flex h-full flex-col gap-6 overflow-y-auto px-3 py-5">
      <div className="flex items-center gap-3 px-3">
        <span className="h-7 w-1 bg-gold-500" aria-hidden />
        <span className="font-serif text-lg text-white">JurisGlobal AI</span>
      </div>
      <NavList items={main} onNavigate={() => setOpen(false)} />
      {admin.length > 0 && (
        <div>
          <p className="mb-1.5 px-3 text-sm text-white/55">Administration</p>
          <NavList items={admin} onNavigate={() => setOpen(false)} />
        </div>
      )}
    </nav>
  );

  return (
    <div className="min-h-screen md:grid md:grid-cols-[17rem_1fr]">
      <aside className="hidden bg-navy-900 md:block">{nav}</aside>

      {open && (
        <div
          className="fixed inset-0 z-40 md:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Menu"
        >
          <button
            className="absolute inset-0 bg-black/50"
            aria-label="Close menu"
            onClick={() => setOpen(false)}
          />
          <aside className="relative h-full w-72 bg-navy-900">{nav}</aside>
        </div>
      )}

      <div className="flex min-w-0 flex-col">
        <header className="flex items-center justify-between gap-3 border-b border-mist-200 bg-white px-4 py-3 md:px-8">
          <button
            className="btn-quiet md:hidden"
            onClick={() => setOpen(true)}
            aria-label="Open menu"
          >
            Menu
          </button>
          <p className="ml-auto truncate text-sm text-slate-600">
            {user.full_name}{" "}
            <span className="text-slate-400">({ROLE_LABELS[user.role]})</span>
          </p>
          <button
            className="btn-quiet"
            onClick={() => {
              signOut();
              router.replace("/login");
            }}
          >
            Sign out
          </button>
        </header>
        <main className="flex-1 px-4 py-6 md:px-8 md:py-8">{children}</main>
      </div>
    </div>
  );
}