import { Platform } from 'react-native';
import Constants from 'expo-constants';

/**
 * Whether the dashboard may create a map.
 *
 * iOS draws Apple Maps and needs nothing. Android draws Google Maps, which needs an API key baked into the build (`GOOGLE_MAPS_API_KEY`, see app.config.js, KI-60). Creating the map WITHOUT one is not a
 * blank map: it throws `IllegalStateException: API key not found` in native code and kills the whole app, and because the session is saved the app then crashes again on every launch.
 * Found on a real phone, 2026-12-09. So the answer is decided from a flag the build records, and the map is simply not created when it is false.
 */
export const mapsKeyConfigured = (): boolean => (Constants.expoConfig?.extra as { mapsKeyConfigured?: boolean } | undefined)?.mapsKeyConfigured === true;

export const mapAvailable = (os: string = Platform.OS, keyConfigured: boolean = mapsKeyConfigured()): boolean => os !== 'android' || keyConfigured;
