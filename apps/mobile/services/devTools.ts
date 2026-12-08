/**
 * Whether the developer-only tools (the motion trace recorder) are available. True in a development build, AND in an internal test build that sets
 * EXPO_PUBLIC_TRACE_RECORDER=1 (the `preview` profile in eas.json, so a tester can record without a laptop). The `production` profile never sets it, so the tools are not in a release.
 * The value is read where Metro inlines it at bundle time; it is a build-time choice, never a setting a person can switch on.
 */
export const traceRecorderEnabled = (dev: boolean = typeof __DEV__ !== 'undefined' && __DEV__, flag: string | undefined = process.env.EXPO_PUBLIC_TRACE_RECORDER): boolean => dev || flag === '1';
