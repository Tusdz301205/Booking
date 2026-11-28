import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, space, type, fw } from '../theme';
import { SheetModal } from '../ui';

export type SelectListOption = Readonly<{ value: string; label: string }>;
interface Props {
  visible: boolean;
  title: string;
  options: readonly (string | SelectListOption)[];
  selectedValue: string;
  onSelect: (value: string) => void;
  onClose: () => void;
  columns?: 1 | 2;
  children?: React.ReactNode;
  footer?: React.ReactNode;
}
export default function SelectListSheet({ visible, title, options, selectedValue, onSelect, onClose, columns = 1, children, footer }: Props) {
  return (
    <SheetModal visible={visible} title={title} onClose={onClose} footer={footer}>
      {children}
      <View accessibilityRole="radiogroup" style={[styles.list, columns === 2 && styles.grid]}>
        {options.map((option) => {
          const value = typeof option === 'string' ? option : option.value;
          const label = typeof option === 'string' ? option : option.label;
          const selected = value === selectedValue;
          return (
            <Pressable
              key={value}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected }}
              onPress={() => onSelect(value)}
              style={({ pressed }) => [styles.item, columns === 2 && styles.half, selected && styles.selected, pressed && !selected && styles.pressed]}
            >
              <Ionicons accessible={false} name={selected ? 'radio-button-on' : 'radio-button-off'} size={22} color={selected ? colors.primary : colors.borderStrong} />
              <Text style={[styles.text, selected && styles.textSelected]}>{label}</Text>
            </Pressable>
          );
        })}
      </View>
    </SheetModal>
  );
}

const styles = StyleSheet.create({
  list: { gap: space.sm },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
  item: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.md, paddingVertical: space.sm, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  half: { width: '48.5%' },
  selected: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  pressed: { backgroundColor: colors.surfacePressed },
  text: { ...type.body, color: colors.heading, flex: 1 },
  textSelected: { ...fw.semibold, color: colors.primary },
});
