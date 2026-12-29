import { Suspense, type ReactNode } from "react";

import { ApiNotReady } from "@/components/ApiNotReady";
import { HomeCatalogTabProvider } from "@/components/home/HomeCatalogTab";
import { PageHeader } from "@/components/home/HomeChrome";
import {
  HomeMainPane,
  HomeNavProvider,
} from "@/components/home/HomeNavTransition";
import { HomeSectionFrame } from "@/components/home/HomeSectionFrame";
import { HomeSidebar } from "@/components/home/HomeSidebar";
import { HomeTabPanels } from "@/components/home/HomeTabPanels";
import { getSessionUser } from "@/lib/auth/session";

export default async function HomeLayout({ children }: { children: ReactNode }) {
  const user = await getSessionUser();
  if (!user) return <ApiNotReady />;

  return (
    <HomeNavProvider>
      <div className="flex h-dvh overflow-hidden bg-white text-zinc-900">
        <HomeSidebar user={user} />
        <main
          className="no-scrollbar min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden bg-[#fafbfc] px-5 py-4 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [&::-webkit-scrollbar]:h-0 [&::-webkit-scrollbar]:w-0"
          style={{ scrollbarWidth: "none" }}
        >
          <HomeCatalogTabProvider>
            <Suspense fallback={<PageHeader title="Home" />}>
              <HomeSectionFrame />
            </Suspense>
            <HomeTabPanels />
          </HomeCatalogTabProvider>
          <HomeMainPane>{children}</HomeMainPane>
        </main>
      </div>
    </HomeNavProvider>
  );
}
