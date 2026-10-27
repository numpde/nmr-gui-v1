import { RESOURCE_LABELS } from "../../ui/resource-presentation";
export const WORKSPACE_COLUMN_DEFINITIONS = {
  users: {
    title: "Users",
    description: "A project can have multiple users, each with a role in that project. Selecting a user uses their credential for subsequent project work."
  },
  projects: {
    title: "Projects",
    description: "A project groups related jobs and can be shared with other users."
  },
  analyses: {
    title: "Analyses",
    /**
     * @displayWhen The Analyses column help is opened.
     * @evidence Analysis kinds describe task contracts; Project discovery determines which kinds this Project enables.
     */
    description: "An analysis type defines a job’s requested task—for example, molecular-structure inference from unassigned peak lists and a formula. Each project enables its own set."
  },
  providers: {
    title: RESOURCE_LABELS.providers,
    description: "Providers advertise support for analysis types. A job can select several; while it is open, each selected provider may start a run."
  },
  uploads: {
    title: RESOURCE_LABELS.uploads,
    /**
     * @displayWhen The Uploads column help is opened.
     * @evidence Directory metadata identifies Project uploads; it does not prove publication, download availability or attachment eligibility.
     */
    description: "Files belong to the project and can be attached to jobs. Listed metadata does not guarantee that a file is available for download or attachment."
  },
  "upload-details": {
    title: "Upload details",
    description: "Prepare a new upload, or review details and available actions for an existing upload."
  },
  jobs: {
    title: RESOURCE_LABELS.jobs,
    description: "A job is one analysis request. Its project, analysis type, input, and submitter are fixed when it is created."
  },
  "job-details": {
    title: RESOURCE_LABELS.jobDetails,
    description: "Prepare a new job, or review details and available actions for an existing job."
  },
  attempts: {
    title: "Attempts",
    description: "Each attempt is one provider run. The same provider can make several attempts for one job."
  },
  results: {
    title: RESOURCE_LABELS.results,
    description: "Each successful attempt has one accepted result. A job can therefore have several, each tied to its attempt and provider."
  }
} as const;

export type WorkspaceColumnId = keyof typeof WORKSPACE_COLUMN_DEFINITIONS;
