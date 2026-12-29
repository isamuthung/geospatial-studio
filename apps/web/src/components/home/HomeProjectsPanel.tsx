"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

import { HomeTableSpinner } from "@/components/home/HomeChrome";
import { ProjectList } from "@/components/home/ProjectLists";
import type { Project, ProjectGroup } from "@/lib/projects";
import { prefetchOnboardingBoundaryCatalog } from "@/lib/onboarding-boundary-catalog";

async function loadList(archived: boolean): Promise<{
  projects: Project[];
  groups: ProjectGroup[];
}> {
  const qs = archived ? "true" : "false";
  const [projectsRes, groupsRes] = await Promise.all([
    fetch(`/api/projects?archived=${qs}`),
    fetch(`/api/projects/groups?archived=${qs}`),
  ]);
  const projects = projectsRes.ok
    ? ((await projectsRes.json()) as Project[])
    : [];
  const groups = groupsRes.ok
    ? ((await groupsRes.json()) as ProjectGroup[])
    : [];
  return {
    projects: Array.isArray(projects) ? projects : [],
    groups: Array.isArray(groups) ? groups : [],
  };
}

export function HomeProjectsPanel() {
  const searchParams = useSearchParams();
  const initialFilter = searchParams.get("folder") || "all";
  const [tick, setTick] = useState(0);
  const [data, setData] = useState<{
    projects: Project[];
    groups: ProjectGroup[];
    archivedProjects: Project[];
    archivedGroups: ProjectGroup[];
  } | null>(null);

  useEffect(() => {
    void prefetchOnboardingBoundaryCatalog();
    const id = window.setTimeout(() => {
      void Promise.all([loadList(false), loadList(true)]).then(
        ([active, archived]) => {
          setData({
            projects: active.projects,
            groups: active.groups,
            archivedProjects: archived.projects,
            archivedGroups: archived.groups,
          });
        },
      );
    }, 0);
    return () => window.clearTimeout(id);
  }, [tick]);

  if (!data) return <HomeTableSpinner />;
  return (
    <ProjectList
      projects={data.projects}
      groups={data.groups}
      archivedProjects={data.archivedProjects}
      archivedGroups={data.archivedGroups}
      initialFilter={initialFilter}
      newProjectHref="/onboarding"
      onRefresh={() => setTick((n) => n + 1)}
    />
  );
}
