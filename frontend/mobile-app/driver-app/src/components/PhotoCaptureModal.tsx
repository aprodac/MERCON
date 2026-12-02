/**
 * In-app camera for the three Loading / Delivery photos. Unlike the phone's
 * own camera it stays open between shots, shows "Photo 2 of 3", the upload
 * bar, the photos taken so far, and a small Gallery tab next to the shutter.
 * Closes itself once all photos are in (the parent sets `visible`).
 *
 * Never a dead end: while permission loads a spinner shows; a refused
 * permission offers phone Settings; and if the live camera hasn't started
 * within a few seconds (some Android phones never report "ready", or another
 * app holds the camera) the driver gets "Try again" and "Use phone camera".
 */
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Image, Linking, Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { Camera, Images, RotateCcw, X } from 'lucide-react-native';
import {
  capturePhoto,
  getDeviceLocationTag,
  pickFromGallery,
  preparePhoto,
  type CapturedPhoto,
} from '@mercon/mobile-shared/lib/camera';
import { useLanguage } from '@mercon/mobile-shared/lib/language-context';
import { UploadProgressBar, type UploadItem } from './UploadProgressBar';
import { brandText } from '@mercon/mobile-shared/lib/brand';
import { haptics } from '@mercon/mobile-shared/lib/haptics';

interface Props {
  visible: boolean;
  photos: CapturedPhoto[];
  uploads: UploadItem[];
  total?: number;
  accent: string;
  onPhoto: (photo: CapturedPhoto) => void;
  onClose: () => void;
}

export function PhotoCaptureModal({ visible, photos, uploads, total = 3, accent, onPhoto, onClose }: Props) {
  const { language } = useLanguage();
  const ur = language === 'ur';
  const [permission, requestPermission] = useCameraPermissions();
  const cameraRef = useRef<CameraView>(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [cameraFailed, setCameraFailed] = useState(false);
  // Shown when the live camera hasn't started in time.
  const [slowStart, setSlowStart] = useState(false);
  // Bumped by "Try again" to mount a fresh camera.
  const [cameraKey, setCameraKey] = useState(0);

  useEffect(() => {
    if (visible && permission && !permission.granted && permission.canAskAgain) requestPermission();
  }, [visible, permission, requestPermission]);

  // Each opening starts clean — an earlier failure or "ready" must not stick
  // (the parent also closes this by setting `visible`, not only via handleClose).
  const [wasVisible, setWasVisible] = useState(visible);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) {
      setReady(false);
      setCameraFailed(false);
      setSlowStart(false);
    }
  }

  const canUseCamera = !!permission?.granted && !cameraFailed;

  // Watchdog: no "camera ready" within 5 s → offer the way out.
  useEffect(() => {
    if (!visible || !canUseCamera || ready) return;
    const id = setTimeout(() => setSlowStart(true), 5000);
    return () => clearTimeout(id);
  }, [visible, canUseCamera, ready, cameraKey]);

  const handleClose = () => {
    setReady(false);
    onClose();
  };

  const retryCamera = () => {
    setReady(false);
    setCameraFailed(false);
    setSlowStart(false);
    setCameraKey((k) => k + 1);
  };

  /** The phone's own camera app — works when the in-app camera won't start. */
  const openPhoneCamera = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const photo = await capturePhoto();
      if (photo) onPhoto(photo);
    } catch (err: any) {
      Alert.alert(ur ? 'کیمرہ' : 'Camera', err?.message ?? (ur ? 'کیمرہ نہیں کھل سکا' : "Couldn't open the camera"));
    } finally {
      setBusy(false);
    }
  };

  const shoot = async () => {
    if (!cameraRef.current || !ready || busy) return;
    haptics.press();
    setBusy(true);
    try {
      const location = getDeviceLocationTag();
      const pic = await cameraRef.current.takePictureAsync({ quality: 1, exif: false, shutterSound: true });
      if (pic?.uri) onPhoto(await preparePhoto(pic.uri, location));
    } catch (err) {
      console.warn('Camera capture failed:', err);
    } finally {
      setBusy(false);
    }
  };

  const fromGallery = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const photo = await pickFromGallery();
      if (photo) onPhoto(photo);
    } catch (err) {
      console.warn('Gallery pick failed:', err);
    } finally {
      setBusy(false);
    }
  };

  const shotNumber = Math.min(photos.length + 1, total);
  const permissionBlocked = !!permission && !permission.granted && !permission.canAskAgain;
  const showRescue = (slowStart && !ready) || cameraFailed;

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={handleClose} statusBarTranslucent>
      <View style={styles.root}>
        {canUseCamera && visible ? (
          <CameraView
            key={cameraKey}
            ref={cameraRef}
            style={StyleSheet.absoluteFill}
            facing="back"
            onCameraReady={() => {
              setReady(true);
              setSlowStart(false);
            }}
            onMountError={() => setCameraFailed(true)}
          />
        ) : (
          <View style={styles.noCamera}>
            {!permission ? (
              <ActivityIndicator color="#FFFFFF" size="large" />
            ) : (
              <Text style={styles.noCameraText}>
                {!permission.granted
                  ? permissionBlocked
                    ? (ur
                      ? brandText('کیمرے کی اجازت بند ہے۔ سیٹنگز میں MERCON → اجازتیں → کیمرہ → اجازت دیں')
                      : brandText('Camera is turned off for MERCON. Open Settings → Permissions → Camera → Allow'))
                    : (ur ? 'تصاویر لینے کے لیے کیمرے کی اجازت دیں' : 'Allow camera access to take trip photos')
                  : cameraFailed
                    ? (ur ? 'کیمرہ نہیں کھل سکا' : "The camera couldn't start")
                    : ''}
              </Text>
            )}
            {permission && !permission.granted && permission.canAskAgain ? (
              <TouchableOpacity style={[styles.permBtn, { backgroundColor: accent }]} onPress={requestPermission}>
                <Text style={styles.permBtnText}>{ur ? 'اجازت دیں' : 'Allow camera'}</Text>
              </TouchableOpacity>
            ) : null}
            {permissionBlocked ? (
              <TouchableOpacity
                style={[styles.permBtn, { backgroundColor: accent }]}
                onPress={() => void Linking.openSettings().catch(() => {})}
              >
                <Text style={styles.permBtnText}>{ur ? 'سیٹنگز کھولیں' : 'Open Settings'}</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        )}

        {/* Camera slow or failed: never leave the driver stuck on a black screen */}
        {showRescue && permission?.granted ? (
          <View style={styles.rescue} pointerEvents="box-none">
            <View style={styles.rescueCard}>
              <Text style={styles.rescueText}>
                {ur ? 'کیمرہ شروع نہیں ہو رہا؟' : 'Camera not starting?'}
              </Text>
              <View style={styles.rescueRow}>
                <TouchableOpacity style={styles.rescueBtnGhost} onPress={retryCamera} disabled={busy}>
                  <RotateCcw size={16} color="#FFFFFF" strokeWidth={2.4} />
                  <Text style={styles.rescueBtnText}>{ur ? 'دوبارہ کوشش' : 'Try again'}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[styles.rescueBtn, { backgroundColor: accent }]} onPress={openPhoneCamera} disabled={busy}>
                  <Camera size={16} color="#FFFFFF" strokeWidth={2.4} />
                  <Text style={styles.rescueBtnText}>{ur ? 'فون کا کیمرہ' : 'Use phone camera'}</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        ) : null}

        <SafeAreaView style={styles.overlay} edges={['top', 'bottom']} pointerEvents="box-none">
          {/* Top: close + counter */}
          <View style={styles.topBar}>
            <TouchableOpacity style={styles.roundBtn} onPress={handleClose} accessibilityLabel={ur ? 'بند کریں' : 'Close camera'}>
              <X size={22} color="#FFFFFF" strokeWidth={2.4} />
            </TouchableOpacity>
            <View style={styles.counterPill}>
              <Text style={styles.counterText}>
                {ur ? `تصویر ${shotNumber} از ${total}` : `Photo ${shotNumber} of ${total}`}
              </Text>
            </View>
            <View style={styles.roundBtnSpacer} />
          </View>

          <View style={styles.bottom}>
            {/* Upload bar */}
            {uploads.length > 0 ? (
              <View style={styles.barCard}>
                <UploadProgressBar items={uploads} total={total} accent={accent} />
              </View>
            ) : null}

            {/* Photos taken so far */}
            <View style={styles.thumbRow}>
              {Array.from({ length: total }).map((_, i) => (
                <View key={i} style={[styles.thumb, i === photos.length && { borderColor: '#FFFFFF' }]}>
                  {photos[i] ? (
                    <Image source={{ uri: photos[i].uri }} style={styles.thumbImg} />
                  ) : (
                    <Text style={styles.thumbNum}>{i + 1}</Text>
                  )}
                </View>
              ))}
            </View>

            {/* Gallery tab · shutter · spacer */}
            <View style={styles.controls}>
              <TouchableOpacity
                style={styles.galleryTab}
                onPress={fromGallery}
                disabled={busy}
                accessibilityLabel={ur ? 'گیلری سے منتخب کریں' : 'Choose from gallery'}
              >
                <Images size={22} color="#FFFFFF" strokeWidth={2} />
                <Text style={styles.galleryText}>{ur ? 'گیلری' : 'Gallery'}</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.shutter, (!canUseCamera || !ready) && styles.shutterDisabled]}
                onPress={shoot}
                disabled={!canUseCamera || !ready || busy}
                accessibilityLabel={ur ? 'تصویر لیں' : 'Take photo'}
              >
                <View style={styles.shutterInner}>
                  {busy ? <ActivityIndicator color={accent} /> : null}
                </View>
              </TouchableOpacity>

              <View style={styles.controlSpacer} />
            </View>
          </View>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000000' },
  overlay: { ...StyleSheet.absoluteFill, justifyContent: 'space-between' },
  noCamera: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 16 },
  noCameraText: { color: '#E2E8F0', fontSize: 16, fontWeight: '600', textAlign: 'center' },
  permBtn: { paddingHorizontal: 22, paddingVertical: 12, borderRadius: 12 },
  permBtnText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
  rescue: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', padding: 24 },
  rescueCard: { backgroundColor: 'rgba(0,0,0,0.75)', borderRadius: 16, padding: 18, gap: 14, alignItems: 'center' },
  rescueText: { color: '#FFFFFF', fontSize: 16, fontWeight: '800', textAlign: 'center' },
  rescueRow: { flexDirection: 'row', gap: 10 },
  rescueBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 16, paddingVertical: 12, borderRadius: 12 },
  rescueBtnGhost: {
    flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 16, paddingVertical: 12, borderRadius: 12,
    borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.6)',
  },
  rescueBtnText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },

  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingTop: 8 },
  roundBtn: {
    width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  roundBtnSpacer: { width: 44 },
  counterPill: { paddingHorizontal: 16, paddingVertical: 8, borderRadius: 20, backgroundColor: 'rgba(0,0,0,0.55)' },
  counterText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },

  bottom: { paddingHorizontal: 16, paddingBottom: 16, gap: 14 },
  barCard: { backgroundColor: '#FFFFFF', borderRadius: 14, paddingHorizontal: 14, paddingTop: 10, paddingBottom: 0 },
  thumbRow: { flexDirection: 'row', justifyContent: 'center', gap: 10 },
  thumb: {
    width: 56, height: 56, borderRadius: 10, overflow: 'hidden', alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.45)', borderWidth: 2, borderColor: 'rgba(255,255,255,0.35)',
  },
  thumbImg: { width: '100%', height: '100%' },
  thumbNum: { color: 'rgba(255,255,255,0.8)', fontSize: 16, fontWeight: '800' },

  controls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 8 },
  galleryTab: {
    width: 64, height: 64, borderRadius: 14, alignItems: 'center', justifyContent: 'center', gap: 2,
    backgroundColor: 'rgba(0,0,0,0.55)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.4)',
  },
  galleryText: { color: '#FFFFFF', fontSize: 11, fontWeight: '700' },
  shutter: {
    width: 80, height: 80, borderRadius: 40, borderWidth: 5, borderColor: '#FFFFFF',
    alignItems: 'center', justifyContent: 'center',
  },
  shutterDisabled: { opacity: 0.4 },
  shutterInner: { width: 62, height: 62, borderRadius: 31, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  controlSpacer: { width: 64 },
});
