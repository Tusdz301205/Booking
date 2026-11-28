import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { getFocusedRouteNameFromRoute } from '@react-navigation/native';
import { colors, elevation, space, type } from '../theme';

export type TabConfig = Record<string, { label: string; icon: keyof typeof Ionicons.glyphMap; activeIcon: keyof typeof Ionicons.glyphMap }>;

/** Original Customer tab presentation with current navigation/event ownership. */
export default function BrandTabBar({ state, navigation, insets, config, hiddenRoutes = [] }: BottomTabBarProps & { config: TabConfig; hiddenRoutes?: string[] }) {
  const { fontScale } = useWindowDimensions();
  const native = useRef({ epoch: 0 }), [epoch, setEpoch] = useState(0);
  useEffect(() => { let alive = true;
    const subscription = AppState.isAvailable === false ? undefined : AppState.addEventListener('change', () => {
      if (alive) { native.current.epoch++; setEpoch(native.current.epoch); }
    });
    return () => { alive = false; subscription?.remove(); };
  }, []);
  const binding = useMemo(() => ({ active: false }), [state, navigation, config, hiddenRoutes, epoch]);
  const latest = useRef(binding); latest.current = binding;
  useEffect(() => { binding.active = true; return () => { binding.active = false; }; }, [binding]);
  const current = () => binding.active && latest.current === binding && native.current.epoch === epoch
    && AppState.currentState === 'active' && navigation.isFocused() && navigation.getState() === state;
  const focused = state.routes[state.index];
  const nested = focused ? getFocusedRouteNameFromRoute(focused) : undefined;
  if (!focused || state.routes.some(route => !Object.hasOwn(config, route.name)) || nested && hiddenRoutes.includes(nested)) return null;
  return (
    <View accessibilityRole="tablist" style={[styles.bar, { paddingBottom: Math.max(insets.bottom, space.sm), minHeight: Math.max(64, Math.ceil(30 + 36 * fontScale + insets.bottom)) }]}>
      {state.routes.map((route, index) => {
        const active = state.index === index;
        const item = config[route.name];
        const onPress = () => {
          if (!current()) return;
          const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
          if (!active && !event.defaultPrevented && current()) navigation.navigate(route.name);
        };
        return (
          <Pressable key={route.key} accessibilityRole="tab" accessibilityLabel={item.label} accessibilityState={{ selected: active }} onPress={onPress} style={styles.tab}>
            {/* Keep the original Android rounded indicator rebuild. */}
            <View key={active ? 'on' : 'off'} style={[styles.indicator, active && styles.indicatorActive]}>
              <Ionicons accessible={false} name={active ? item.activeIcon : item.icon} size={21} color={active ? colors.onPrimary : colors.secondaryText} />
            </View>
            <Text style={[styles.label, { color: active ? colors.primary : colors.secondaryText }]}>{item.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.divider, paddingTop: space.sm, ...elevation.raised },
  tab: { flex: 1, minHeight: 52, alignItems: 'center', justifyContent: 'center', gap: 2, paddingHorizontal: 2 },
  indicator: { width: 56, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', backgroundColor: colors.surface },
  indicatorActive: { backgroundColor: colors.primary },
  label: { ...type.tab, textAlign: 'center' },
});
