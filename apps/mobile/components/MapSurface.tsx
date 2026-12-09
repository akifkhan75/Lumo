import React, { useEffect, useRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import MapView, { Circle, Marker } from 'react-native-maps';
import { isStale, type Fix } from '../services/locationFormat';
import { mapAvailable } from '../services/mapAvailability';

/**
 * The dashboard map. It draws ONE thing: the device's own position, and only when there
 * is a real, usable fix. With no fix it shows a neutral world view and says so; it never
 * centres on a made-up place or draws a marker "for show".
 *
 * Not drawn here, on purpose: hazard reports (Phase 4 — a deliberate change, with its own
 * confidence-and-age rules) and journeys (milestone 1.10).
 *
 * A map is not operable by a screen reader. The position is also stated as text by
 * LocationStatus, which is the accessible equivalent.
 */

const WORLD = { latitude: 20, longitude: 0, latitudeDelta: 100, longitudeDelta: 100 };
/** Zoom to roughly the fix's own error radius, never tighter than a street. */
const regionFor = (fix: Fix) => {
  const delta = Math.max(0.005, (fix.accuracyM * 4) / 111_000);
  return { latitude: fix.latitude, longitude: fix.longitude, latitudeDelta: delta, longitudeDelta: delta };
};

/**
 * Shown INSTEAD of the map when this build cannot draw one (an Android build with no Google Maps key). Creating the map there crashes the app, so nothing here touches react-native-maps.
 * It says so plainly: the position is still written as text at the top of the screen.
 */
function MapUnavailable() {
  return (
    <View style={[StyleSheet.absoluteFill, styles.unavailable]} accessible accessibilityLabel="The map is not available in this build. Your position, if known, is written as text at the top of the screen.">
      <Text style={styles.unavailableTitle}>Map not available</Text>
      <Text style={styles.unavailableText}>This build cannot draw a map. Your position, if known, is written at the top of the screen, and everything else works.</Text>
    </View>
  );
}

export default function MapSurface(props: { fix: Fix | null; now?: () => number }) {
  // Decided before any map hook or view exists, and stable for the life of the build.
  return mapAvailable() ? <LiveMap {...props} /> : <MapUnavailable />;
}

function LiveMap({ fix, now = Date.now }: { fix: Fix | null; now?: () => number }) {
  const ref = useRef<MapView>(null);
  useEffect(() => {
    if (fix) ref.current?.animateToRegion(regionFor(fix), 400);
  }, [fix]);

  const stale = fix ? isStale(fix, now()) : false;

  return (
    <View
      style={StyleSheet.absoluteFill}
      accessible
      accessibilityLabel="Map. Your position, if known, is also written as text at the top of the screen."
    >
      <MapView
        ref={ref}
        style={StyleSheet.absoluteFill}
        initialRegion={fix ? regionFor(fix) : WORLD}
        // Lumo draws its own marker; the platform's blue dot would be a second, unlabelled claim.
        showsUserLocation={false}
        toolbarEnabled={false}
        rotateEnabled={false}
        pitchEnabled={false}
      >
        {fix && (
          <>
            <Circle
              center={fix}
              radius={fix.accuracyM}
              strokeColor={stale ? 'rgba(90,109,125,0.8)' : 'rgba(31,122,100,0.85)'}
              fillColor={stale ? 'rgba(90,109,125,0.15)' : 'rgba(31,122,100,0.15)'}
            />
            <Marker
              coordinate={fix}
              title={stale ? 'Last known position' : 'Your position'}
              pinColor={stale ? 'gray' : '#1F7A64'}
            />
          </>
        )}
      </MapView>
      {!fix && (
        <View style={styles.note} pointerEvents="none">
          <Text style={styles.noteText}>Your position isn't known, so the map isn't centred on you.</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  unavailable: { backgroundColor: '#0A2030', alignItems: 'center', justifyContent: 'center', padding: 32 },
  unavailableTitle: { color: '#FFFFFF', fontSize: 18, fontWeight: '700', marginBottom: 8 },
  unavailableText: { color: '#DDE6EB', fontSize: 15, textAlign: 'center', lineHeight: 22 },
  note: { position: 'absolute', bottom: 12, start: 16, end: 16, backgroundColor: 'rgba(255,255,255,0.92)', padding: 8, borderRadius: 8 },
  noteText: { color: '#0A2030', fontSize: 14 },
});
