"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { Shell } from "@/components/Shell";
import { useAuth } from "@/lib/auth";

export default function ProtectedAppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { user, loading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!loading && !user) router.replace("/login");
  }, [loading, user, router]);

  const waitingForAuth = loading || !user;

  if (waitingForAuth) {
    return (
      <>
        <div hidden>{children}</div>
        <div className="grid min-h-screen place-items-center text-slate-600">
          Loading…
        </div>
      </>
    );
  }

  return <Shell>{children}</Shell>;
}
