import React, { useEffect, useRef } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import MapView, { Circle, Marker } from 'react-native-maps';
import { isStale, type Fix } from '../services/locationFormat';
import { HAZARD_TYPE_LABELS, type NearbyHazardReport } from '@lumo/types';
import { CONFIDENCE_LINE, describeAge } from '../services/hazardCopy';
import MapLibreSurface from './MapLibreSurface';

/**
 * The dashboard map. It draws ONE thing: the device's own position, and only when there
 * is a real, usable fix. With no fix it shows a neutral world view and says so; it never
 * centres on a made-up place or draws a marker "for show".
 *
 * Android also pins nearby community reports (MapLibreSurface: ring = one reporter, filled = confirmed, always captioned unverified). iOS (Apple Maps) does not pin them yet; they are listed in the Community Hub.
 * Journeys are not drawn (milestone 1.10).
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
 * Android draws MapLibre on OpenFreeMap tiles (no API key, no account); iOS draws Apple Maps through react-native-maps (also no key). The Google map is NEVER created on Android: without an API key it is a
 * hard native crash that no JavaScript can catch (KI-60, found on a real phone), so Android does not use react-native-maps at all.
 */
export default function MapSurface(props: { fix: Fix | null; now?: () => number; hazards?: NearbyHazardReport[] }) {
  return Platform.OS === 'android' ? <MapLibreSurface {...props} /> : <LiveMap fix={props.fix} now={props.now} hazards={props.hazards} />;
}

function LiveMap({ fix, now = Date.now, hazards = [] }: { fix: Fix | null; now?: () => number; hazards?: NearbyHazardReport[] }) {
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
        {/* Community reports: amber pins, titled with the type, and a callout that says how old, how confirmed, and that it is unverified. Same wording as the Android card and the Community list. */}
        {hazards.map((h) => (
          <Marker
            key={h.id}
            coordinate={h.coordinates}
            pinColor={h.confidence === 'unconfirmed' ? '#F59E0B' : '#B45309'}
            title={HAZARD_TYPE_LABELS[h.type] ?? 'Reported condition'}
            description={`${describeAge(h.reportedAt)}. ${CONFIDENCE_LINE(h)}. A community report, not checked by Lumo.`}
          />
        ))}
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
  note: { position: 'absolute', bottom: 12, start: 16, end: 16, backgroundColor: 'rgba(255,255,255,0.92)', padding: 8, borderRadius: 8 },
  noteText: { color: '#0A2030', fontSize: 14 },
});
