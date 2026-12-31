/** Text + up to 4 pictures, for sending feedback and for replying. The buttons under it are the caller's. */
import React from 'react';
import { ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Image } from 'expo-image';
import { ImagePlus, X } from 'lucide-react-native';
import { choosePhoto, type CapturedPhoto } from '@mercon/mobile-shared/lib/camera';
import { getApiErrorMessage } from '@mercon/mobile-shared/lib/api';
import { C, NO_OUTLINE } from '../costs/formUi';

const MAX_PICTURES = 4;

export function Composer({ text, onText, photos, onPhotos, placeholder, onError, tall, children }: {
  text: string; onText: (t: string) => void; photos: CapturedPhoto[]; onPhotos: (next: (p: CapturedPhoto[]) => CapturedPhoto[]) => void;
  placeholder: string; onError: (message: string) => void; tall?: boolean; children: React.ReactNode;
}) {
  const add = async () => {
    try {
      const photo = await choosePhoto();
      if (photo) onPhotos((p) => [...p, photo].slice(0, MAX_PICTURES));
    } catch (e) { onError(getApiErrorMessage(e)); }
  };
  return (
    <View style={{ gap: 10 }}>
      <TextInput value={text} onChangeText={onText} placeholder={placeholder} placeholderTextColor={C.faint} multiline maxLength={4000}
        style={[s.input, tall && { minHeight: 120 }, NO_OUTLINE]} accessibilityLabel={placeholder} />
      {photos.length ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {photos.map((p) => (
            <View key={p.uri}>
              <Image source={{ uri: p.uri }} style={s.shot} contentFit="cover" />
              <TouchableOpacity style={s.remove} hitSlop={8} onPress={() => onPhotos((all) => all.filter((x) => x.uri !== p.uri))} accessibilityRole="button" accessibilityLabel="Remove picture">
                <X size={13} color="#fff" strokeWidth={3} />
              </TouchableOpacity>
            </View>
          ))}
        </ScrollView>
      ) : null}
      <View style={s.row}>
        <TouchableOpacity style={[s.add, photos.length >= MAX_PICTURES && { opacity: 0.4 }]} disabled={photos.length >= MAX_PICTURES} onPress={add} accessibilityRole="button" accessibilityLabel="Add picture">
          <ImagePlus size={20} color={C.ink} /><Text style={s.addText}>Picture</Text>
        </TouchableOpacity>
        <View style={{ flex: 1 }} />
        {children}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  input: { borderRadius: 14, backgroundColor: C.field, paddingHorizontal: 14, paddingVertical: 11, minHeight: 46, maxHeight: 160, fontSize: 15, color: C.ink, textAlignVertical: 'top' },
  shot: { width: 64, height: 64, borderRadius: 12, backgroundColor: C.field },
  remove: { position: 'absolute', top: 4, right: 4, width: 22, height: 22, borderRadius: 11, backgroundColor: 'rgba(0,0,0,0.65)', alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  add: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, paddingRight: 8 },
  addText: { fontSize: 14, fontWeight: '700', color: C.ink },
});
