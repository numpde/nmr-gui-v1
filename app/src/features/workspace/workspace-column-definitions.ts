export const WORKSPACE_COLUMN_DEFINITIONS = {
  users: {
    title: "Users",
    description: "Users whose credentials are available in this browser."
  },
  projects: {
    title: "Projects",
    description: "Projects available to the selected User."
  },
  analyses: {
    title: "Analyses",
    description: "Analysis types available in the selected Project."
  },
  providers: {
    title: "Providers",
    description: "Providers available for the selected Analysis, including any assigned to the selected Job."
  },
  jobs: {
    title: "Jobs",
    description: "Jobs in the selected Project, including a Job being prepared."
  },
  "job-details": {
    title: "Job details",
    description: "Details, input, providers, and actions for the selected Job or Job being prepared."
  },
  attempts: {
    title: "Attempts",
    description: "Provider execution attempts for the selected Job."
  },
  results: {
    title: "Results",
    description: "Results produced for the selected Job."
  }
} as const;

export type WorkspaceColumnId = keyof typeof WORKSPACE_COLUMN_DEFINITIONS;
