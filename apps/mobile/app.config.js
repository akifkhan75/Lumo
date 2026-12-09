// Static config lives in app.json. This adds only what must not be committed: the
// Android Google Maps key (and a flag saying whether this build has one). Without GOOGLE_MAPS_API_KEY the Android map shows no tiles
// (iOS uses Apple Maps and needs none). Never put the key in app.json.
const base = require('./app.json');

module.exports = () => {
  const key = process.env.GOOGLE_MAPS_API_KEY;
  const expo = { ...base.expo };
  // The app must know whether this build HAS a key. Creating a Google map on Android without one is a hard native crash (IllegalStateException: API key not found), which no JavaScript can catch,
  // so MapSurface draws a plain panel instead when this is false (services/mapAvailability.ts). Only whether a key exists is recorded here, never the key.
  expo.extra = { ...(expo.extra || {}), mapsKeyConfigured: Boolean(key) };
  if (key) {
    expo.android = { ...expo.android, config: { ...(expo.android && expo.android.config), googleMaps: { apiKey: key } } };
  }
  return { expo };
};
