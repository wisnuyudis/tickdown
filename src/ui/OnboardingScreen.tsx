import React from 'react';
import { StatusBar, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { OnboardingReason } from '../client/onboarding';
import { Button } from './parts';
import type { Palette } from './theme';

/**
 * The one screen an install or an update opens on.
 *
 * Deliberately thin. It asks for nothing, collects nothing and explains
 * nothing the app does not explain by being used — its real job is to be a
 * moment where the app is allowed to claim its client identifier before the
 * user reaches anything that matters. Making that moment look like a form
 * would invite people to wonder what it wanted from them.
 */
export function OnboardingScreen({
  reason,
  palette,
  dark,
  onDone,
}: {
  reason: OnboardingReason;
  palette: Palette;
  dark: boolean;
  onDone: () => void;
}) {
  const fresh = reason === 'install';

  return (
    <SafeAreaView
      style={[styles.flex, { backgroundColor: palette.bg }]}
      edges={['top', 'bottom', 'left', 'right']}>
      <StatusBar barStyle={dark ? 'light-content' : 'dark-content'} />

      <View style={styles.body}>
        <Text style={[styles.wordmark, { color: palette.text }]}>
          {fresh ? 'Tickdown' : 'Updated'}
        </Text>
        <Text style={[styles.copy, { color: palette.muted }]}>
          {fresh
            ? 'SLA timers that only count down during working hours. Nights, weekends and holidays do not burn the budget.'
            : 'Tickdown has been updated. Your timers, policies and calendars are where you left them.'}
        </Text>
      </View>

      <View style={styles.footer}>
        <Button label={fresh ? 'Get started' : 'Continue'} palette={palette} onPress={onDone} />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  body: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 28,
  },
  wordmark: { fontSize: 34, fontWeight: '700', letterSpacing: -0.8 },
  copy: { fontSize: 15, lineHeight: 22, marginTop: 10 },
  footer: { paddingHorizontal: 20, paddingBottom: 12 },
});
