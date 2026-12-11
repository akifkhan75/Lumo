/** Human labels for the public hazard types shown in the review queue. Pure, so a renamed type is caught by a test, not in production. Mirrors HAZARD_TYPE_LABELS in @lumo/types for the public types. */
export const HAZARD_TYPE_LABELS: Record<string, string> = {
  POOR_LIGHTING: 'Lighting out',
  OBSTRUCTED_PATH: 'Path blocked',
  BROKEN_INFRASTRUCTURE: 'Broken pavement or steps',
  UNSAFE_CROSSING: 'Unsafe crossing',
  OTHER: 'Other condition',
};
export const labelForType = (type: string): string => HAZARD_TYPE_LABELS[type] ?? 'Reported condition';
