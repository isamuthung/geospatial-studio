"use client";

import { createContext, useContext, type ReactNode } from "react";

import {
  DEFAULT_PROJECT_FORMAT,
  setRuntimeProjectFormat,
  type ProjectFormatOpts,
} from "@/lib/project-format";

const ProjectFormatContext = createContext<ProjectFormatOpts>(DEFAULT_PROJECT_FORMAT);

export function ProjectFormatProvider({
  value,
  children,
}: {
  value: ProjectFormatOpts;
  children: ReactNode;
}) {
  setRuntimeProjectFormat(value);
  return (
    <ProjectFormatContext.Provider value={value}>
      {children}
    </ProjectFormatContext.Provider>
  );
}

export function useProjectFormat(): ProjectFormatOpts {
  return useContext(ProjectFormatContext);
}
