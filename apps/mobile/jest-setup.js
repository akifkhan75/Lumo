// Mock @expo/vector-icons
jest.mock('@expo/vector-icons', () => ({
  Feather: 'Feather',
  Ionicons: 'Ionicons',
  MaterialIcons: 'MaterialIcons',
}));

jest.mock('@expo/vector-icons/Feather', () => 'Feather');

// Mock expo-sensors
jest.mock('expo-sensors', () => ({
  Accelerometer: {
    addListener: jest.fn(() => ({ remove: jest.fn() })),
    removeAllListeners: jest.fn(),
    setUpdateInterval: jest.fn(),
    isAvailableAsync: jest.fn(() => Promise.resolve(true)),
    getPermissionsAsync: jest.fn(() => Promise.resolve({ status: 'granted' })),
    requestPermissionsAsync: jest.fn(() => Promise.resolve({ status: 'granted' })),
  },
}));

// Mock @react-native-voice/voice
const mockVoice = {
  onSpeechStart: jest.fn(),
  onSpeechRecognized: jest.fn(),
  onSpeechEnd: jest.fn(),
  onSpeechError: jest.fn(),
  onSpeechResults: jest.fn(),
  start: jest.fn(() => Promise.resolve()),
  stop: jest.fn(() => Promise.resolve()),
  destroy: jest.fn(() => Promise.resolve()),
  removeAllListeners: jest.fn(),
};

jest.mock('@react-native-voice/voice', () => ({
  __esModule: true,
  default: mockVoice,
  ...mockVoice,
}));

// Mock expo-secure-store with an in-memory keystore. It is a native module, so
// without this the suite fails to boot. The map is exposed so a test can seed or
// inspect what is "stored"; the functions are jest.fn so a test can make one fail.
jest.mock('expo-secure-store', () => {
  const store = new Map();
  return {
    AFTER_FIRST_UNLOCK: 'AFTER_FIRST_UNLOCK',
    getItemAsync: jest.fn(async (key) => (store.has(key) ? store.get(key) : null)),
    setItemAsync: jest.fn(async (key, value) => { store.set(key, value); }),
    deleteItemAsync: jest.fn(async (key) => { store.delete(key); }),
    __store: store,
  };
});

// Mock expo-location. A native module, so without this the suite fails to boot. The
// defaults are "never asked" and "no fix": a test that needs a position drives the
// watch callback itself.
jest.mock('expo-location', () => ({
  Accuracy: { Balanced: 3 },
  getForegroundPermissionsAsync: jest.fn(async () => ({ status: 'undetermined', granted: false, canAskAgain: true })),
  requestForegroundPermissionsAsync: jest.fn(async () => ({ status: 'denied', granted: false, canAskAgain: false })),
  watchPositionAsync: jest.fn(async () => ({ remove: jest.fn() })),
  reverseGeocodeAsync: jest.fn(async () => []),
  geocodeAsync: jest.fn(async () => []),
}));

// react-native-maps is a native view; render its pieces as plain host components that
// keep their props so tests can see what was drawn.
jest.mock('react-native-maps', () => {
  const React = require('react');
  const { View } = require('react-native');
  const MapView = React.forwardRef((props, ref) => {
    React.useImperativeHandle(ref, () => ({ animateToRegion: jest.fn() }));
    return React.createElement(View, { testID: 'map', ...props }, props.children);
  });
  const Marker = (props) => React.createElement(View, { testID: 'map-marker', ...props });
  const Circle = (props) => React.createElement(View, { testID: 'map-circle', ...props });
  return { __esModule: true, default: MapView, Marker, Circle };
});


// expo-sms: native. Defaults are "the composer is available, and the result cannot be known"; a test drives it.
jest.mock('expo-sms', () => ({
  isAvailableAsync: jest.fn(async () => true),
  sendSMSAsync: jest.fn(async () => ({ result: 'unknown' })),
}));

// expo-notifications / expo-constants: native. Defaults are "no permission, nothing arrives, no project id".
jest.mock('expo-notifications', () => ({
  AndroidImportance: { MAX: 5 },
  setNotificationHandler: jest.fn(),
  setNotificationChannelAsync: jest.fn(async () => undefined),
  setNotificationCategoryAsync: jest.fn(async () => undefined),
  getPermissionsAsync: jest.fn(async () => ({ granted: false, status: 'undetermined', canAskAgain: true })),
  requestPermissionsAsync: jest.fn(async () => ({ granted: false, status: 'denied', canAskAgain: false })),
  getExpoPushTokenAsync: jest.fn(async () => ({ data: 'ExponentPushToken[abcdefghijklmnopqrstuv]' })),
  addNotificationReceivedListener: jest.fn(() => ({ remove: jest.fn() })),
  addNotificationResponseReceivedListener: jest.fn(() => ({ remove: jest.fn() })),
  getLastNotificationResponseAsync: jest.fn(async () => null),
  SchedulableTriggerInputTypes: { TIME_INTERVAL: 'timeInterval' },
  scheduleNotificationAsync: jest.fn(async () => 'reminder-1'),
  cancelScheduledNotificationAsync: jest.fn(async () => undefined),
}));
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: {} }, easConfig: undefined } }));
jest.mock('expo-device', () => ({ isDevice: true }));

// The shared emergency profile must not be screenshot (PRO-6). The hook is a native FLAG_SECURE on Android; nothing to do under test.
jest.mock('expo-screen-capture', () => ({ usePreventScreenCapture: jest.fn() }));

// The alarm (RES-19): the player and keep-awake are native. The siren asset is a plain file.
jest.mock('expo-audio', () => ({ setAudioModeAsync: jest.fn(async () => undefined), useAudioPlayer: jest.fn(() => ({ play: jest.fn(), pause: jest.fn(), seekTo: jest.fn(), loop: false, volume: 1 })), useAudioPlayerStatus: jest.fn(() => ({ playing: false })) }));
jest.mock('expo-battery', () => ({ useBatteryLevel: jest.fn(() => -1), useBatteryState: jest.fn(() => 0) }));
jest.mock('expo-keep-awake', () => ({ activateKeepAwakeAsync: jest.fn(async () => undefined), deactivateKeepAwake: jest.fn(async () => undefined) }));

// @maplibre/maplibre-react-native is a native view (the Android map). Render its pieces as plain host components that keep their props so tests can see what was drawn.
jest.mock('@maplibre/maplibre-react-native', () => {
  const React = require('react');
  const { View } = require('react-native');
  const Map = (props) => React.createElement(View, { testID: 'maplibre-map', ...props }, props.children);
  const Camera = React.forwardRef((props, ref) => {
    React.useImperativeHandle(ref, () => ({ easeTo: jest.fn(), jumpTo: jest.fn(), flyTo: jest.fn(), zoomTo: jest.fn(), fitBounds: jest.fn(), setStop: jest.fn() }));
    return React.createElement(View, { testID: 'maplibre-camera', ...props });
  });
  const GeoJSONSource = (props) => React.createElement(View, { testID: 'maplibre-source', ...props }, props.children);
  const Layer = (props) => React.createElement(View, { testID: 'maplibre-layer', ...props });
  return { __esModule: true, Map, Camera, GeoJSONSource, Layer };
});

// expo-camera, expo-file-system, expo-crypto: native modules used by evidence capture (components/EvidenceRecorder.tsx).
jest.mock('expo-camera', () => {
  const React = require('react');
  const CameraView = React.forwardRef((props, ref) => {
    React.useImperativeHandle(ref, () => ({ recordAsync: jest.fn(() => new Promise(() => {})), stopRecording: jest.fn() }));
    return React.createElement('CameraView', { testID: 'camera-view', mute: props.mute, mode: props.mode });
  });
  return { CameraView, useCameraPermissions: () => [{ granted: false }, jest.fn(), jest.fn()] };
});
jest.mock('expo-file-system', () => ({ File: class { arrayBuffer() { return Promise.resolve(new ArrayBuffer(4)); } } }));
jest.mock('expo-crypto', () => ({ CryptoDigestAlgorithm: { SHA256: 'SHA-256' }, digest: jest.fn(() => Promise.resolve(new ArrayBuffer(32))) }));
