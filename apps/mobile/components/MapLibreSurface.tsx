import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Camera, GeoJSONSource, Layer, Map, type CameraRef } from '@maplibre/maplibre-react-native';
import { isStale, type Fix } from '../services/locationFormat';
import { HAZARD_TYPE_LABELS, type NearbyHazardReport } from '@lumo/types';
import { CONFIDENCE_LINE, describeAge } from '../services/hazardCopy';
import { hazardFeatures, MAP_ATTRIBUTION, MAP_STYLE_URL, WORLD_CENTER, WORLD_ZOOM, circlePolygon, lngLat, pointFeature, zoomForAccuracy } from '../services/mapGeometry';

/**
 * The Android map: MapLibre drawing OpenFreeMap tiles. It needs no API key and no account (the previous Google map crashed the whole app without a key: KI-60). iOS keeps Apple Maps (MapSurface.tsx).
 *
 * It draws ONE thing, as before: the device's own position and its accuracy circle, and only when there is a real fix. With no fix it shows the world and says so.
 * If the map style or its tiles cannot be loaded (no connection, the provider unreachable) it says so in words and the rest of the app is unaffected; it never shows a blank rectangle as if it were a map.
 * The tile attribution is always on screen. Tile requests tell the provider roughly where the person is looking (KI-61).
 */
export default function MapLibreSurface({ fix, now = Date.now, hazards = [] }: { fix: Fix | null; now?: () => number; hazards?: NearbyHazardReport[] }) {
  const camera = useRef<CameraRef>(null);
  const [failed, setFailed] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const open = hazards.find((h) => h.id === openId) ?? null;
  const stale = fix ? isStale(fix, now()) : false;

  useEffect(() => {
    if (fix) camera.current?.easeTo({ center: lngLat(fix), zoom: zoomForAccuracy(fix.accuracyM, fix.latitude), duration: 400 });
  }, [fix]);

  const accent = stale ? '#5A6D7D' : '#1F7A64';
  return (
    <View
      style={StyleSheet.absoluteFill}
      accessible
      accessibilityLabel="Map. Your position, if known, is also written as text at the top of the screen."
    >
      <Map
        style={StyleSheet.absoluteFill}
        mapStyle={MAP_STYLE_URL}
        onDidFailLoadingMap={() => setFailed(true)}
        onDidFinishLoadingMap={() => setFailed(false)}
        touchRotate={false}
        touchPitch={false}
        logo={false}
      >
        <Camera
          ref={camera}
          initialViewState={fix ? { center: lngLat(fix), zoom: zoomForAccuracy(fix.accuracyM, fix.latitude) } : { center: WORLD_CENTER, zoom: WORLD_ZOOM }}
        />
        {hazards.length > 0 && (
          <GeoJSONSource id="lumo-hazards" data={hazardFeatures(hazards)} onPress={(e) => { const id = e.nativeEvent.features?.[0]?.properties?.id; if (typeof id === 'string') setOpenId(id); }}>
            <Layer id="lumo-hazards-ring" type="circle" paint={{ 'circle-radius': 8, 'circle-color': ['case', ['==', ['get', 'solid'], 1], '#B45309', '#FFFFFF'], 'circle-stroke-color': '#B45309', 'circle-stroke-width': 2.5 }} />
          </GeoJSONSource>
        )}
        {fix && (
          <>
            <GeoJSONSource id="lumo-accuracy" data={circlePolygon(fix, fix.accuracyM)}>
              <Layer id="lumo-accuracy-fill" type="fill" paint={{ 'fill-color': accent, 'fill-opacity': 0.15 }} />
              <Layer id="lumo-accuracy-line" type="line" paint={{ 'line-color': accent, 'line-opacity': 0.85, 'line-width': 2 }} />
            </GeoJSONSource>
            <GeoJSONSource id="lumo-position" data={pointFeature(fix)}>
              <Layer id="lumo-position-halo" type="circle" paint={{ 'circle-radius': 11, 'circle-color': '#FFFFFF' }} />
              <Layer id="lumo-position-dot" type="circle" paint={{ 'circle-radius': 7, 'circle-color': accent }} />
            </GeoJSONSource>
          </>
        )}
      </Map>
      {hazards.length > 0 && (
        <View style={styles.hazardKey} pointerEvents="none">
          <Text style={styles.hazardKeyText}>{`${hazards.length} community report${hazards.length === 1 ? '' : 's'} nearby, unverified. Ring: one person. Filled: confirmed.`}</Text>
        </View>
      )}
      {open && (
        <View style={styles.hazardCard} accessibilityLiveRegion="polite">
          <Text style={styles.hazardCardTitle}>{HAZARD_TYPE_LABELS[open.type] ?? 'Reported condition'}</Text>
          <Text style={styles.hazardCardText}>{`${describeAge(open.reportedAt)}. ${CONFIDENCE_LINE(open)}.`}</Text>
          <Text style={styles.hazardCardText}>A community report, not checked by Lumo. It may be out of date.</Text>
          <TouchableOpacity onPress={() => setOpenId(null)} accessibilityRole="button" accessibilityLabel="Close this report" style={styles.hazardCardClose}>
            <Text style={styles.hazardCardCloseText}>Close</Text>
          </TouchableOpacity>
        </View>
      )}
      {failed && (
        <View style={styles.failed} pointerEvents="none">
          <Text style={styles.failedTitle}>The map could not be loaded</Text>
          <Text style={styles.failedText}>Check your connection. Your position, if known, is written at the top of the screen, and everything else works.</Text>
        </View>
      )}
      {!fix && !failed && (
        <View style={styles.note} pointerEvents="none">
          <Text style={styles.noteText}>Your position isn't known, so the map isn't centred on you.</Text>
        </View>
      )}
      {/* A container with both edges set, so the text WRAPS (a bare absolutely-positioned Text was clipped on Android and lost the OpenFreeMap credit). Kept clear of the chat button on the right. */}
      <View style={styles.attributionBox} pointerEvents="none">
        <Text style={styles.attributionText} accessibilityLabel="Map data from OpenStreetMap contributors, OpenMapTiles and OpenFreeMap">{MAP_ATTRIBUTION}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  failed: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(10,32,48,0.92)', alignItems: 'center', justifyContent: 'center', padding: 32 },
  failedTitle: { color: '#FFFFFF', fontSize: 18, fontWeight: '700', marginBottom: 8 },
  failedText: { color: '#DDE6EB', fontSize: 15, textAlign: 'center', lineHeight: 22 },
  note: { position: 'absolute', bottom: 150, start: 16, end: 96, backgroundColor: 'rgba(255,255,255,0.92)', padding: 8, borderRadius: 8 },
  noteText: { color: '#0A2030', fontSize: 14 },
  hazardKey: { position: 'absolute', bottom: 150, start: 8, end: 104, backgroundColor: 'rgba(255,255,255,0.92)', paddingHorizontal: 6, paddingVertical: 3, borderRadius: 4 },
  hazardKeyText: { color: '#2B3E4E', fontSize: 12 },
  hazardCard: { position: 'absolute', top: 330, start: 12, end: 12, backgroundColor: '#FFFFFF', borderRadius: 10, padding: 12, gap: 4 },
  hazardCardTitle: { color: '#041623', fontSize: 16, fontWeight: '700' },
  hazardCardText: { color: '#2B3E4E', fontSize: 14 },
  hazardCardClose: { alignSelf: 'flex-start', minHeight: 44, minWidth: 64, alignItems: 'center', justifyContent: 'center' },
  hazardCardCloseText: { color: '#1F7A64', fontSize: 16, fontWeight: '700' },
  attributionBox: { position: 'absolute', bottom: 112, start: 8, end: 104, backgroundColor: 'rgba(255,255,255,0.88)', paddingHorizontal: 4, paddingVertical: 2, borderRadius: 3, alignSelf: 'flex-start' },
  attributionText: { color: '#2B3E4E', fontSize: 11 },
});
