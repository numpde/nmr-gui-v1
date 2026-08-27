export const WORKSPACE_COLUMN_DEFINITIONS = {
  users: {
    title: "Users",
    description: "Users with credentials available in this browser."
  },
  projects: {
    title: "Projects",
    description: "Projects available to the selected user."
  },
  analyses: {
    title: "Analyses",
    description: "Analysis types for the selected project."
  },
  providers: {
    title: "Providers",
    description: "Providers for the selected analysis, including those assigned to the selected job."
  },
  jobs: {
    title: "Jobs",
    description: "Jobs in the selected project, including a new job being prepared."
  },
  "job-details": {
    title: "Job details",
    description: "Details, input, and available actions for the selected job."
  },
  attempts: {
    title: "Attempts",
    description: "Attempts by providers to run the selected job."
  },
  results: {
    title: "Results",
    description: "Results produced for the selected job."
  }
} as const;

export type WorkspaceColumnId = keyof typeof WORKSPACE_COLUMN_DEFINITIONS;
