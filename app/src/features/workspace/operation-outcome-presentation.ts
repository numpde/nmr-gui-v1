/** Adds the captured resource identity to an operation outcome without changing that outcome. */
export function jobOutcomeMessage(jobRef: string, message: string): string {
  return `Job ${jobRef}: ${message}`;
}

export function jobSubmissionOutcomeMessage(projectRef: string, message: string): string {
  return `Job submission in Project ${projectRef}: ${message}`;
}

export function uploadOutcomeMessage(uploadRef: string, message: string): string {
  return `Upload ${uploadRef}: ${message}`;
}
