import type { ReactNode } from "react";
import { ApiNotReady } from "@/components/ApiNotReady";

import { getSessionUser } from "@/lib/auth/session";

export default async function OnboardingLayout({ children }: { children: ReactNode }) {
  const user = await getSessionUser();
  if (!user) return <ApiNotReady />;
  return <div className="h-dvh overflow-hidden bg-[#f3f4f6]">{children}</div>;
}
