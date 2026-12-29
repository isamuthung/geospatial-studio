/** Guard rails that keep one browser tab responsive. There are no plans or quotas. */
export const APP_LIMITS = {
  /** Study areas in one workflow run. Every California county fits. */
  workflowRows: 60,
  tableRows: 500,
  slides: 80,
  uploadMb: 1024,
} as const;
