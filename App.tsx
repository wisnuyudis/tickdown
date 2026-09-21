/**
 * Tickdown — SLA timers that only count down during working hours.
 *
 * @format
 */

import React from 'react';
import { useColorScheme } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { useOnboarding } from './src/state/useOnboarding';
import { useSecurityAlert } from './src/state/useSecurityAlert';
import { HomeScreen } from './src/ui/HomeScreen';
import { OnboardingScreen } from './src/ui/OnboardingScreen';
import { SecuritySheet } from './src/ui/SecuritySheet';
import { dark, light } from './src/ui/theme';

function App() {
  const scheme = useColorScheme();
  const { alert, dismiss } = useSecurityAlert();
  const { reason, finish } = useOnboarding();
  const palette = scheme === 'dark' ? dark : light;

  // Onboarding replaces the app rather than covering it. There is nothing
  // underneath worth glimpsing on a first run, and on an update a half-visible
  // list behind a panel just invites people to tap through it.
  if (reason) {
    return (
      <SafeAreaProvider>
        <OnboardingScreen
          reason={reason}
          palette={palette}
          dark={scheme === 'dark'}
          onDone={finish}
        />
      </SafeAreaProvider>
    );
  }

  return (
    <SafeAreaProvider>
      <HomeScreen />
      <SecuritySheet alert={alert} palette={palette} onDismiss={dismiss} />
    </SafeAreaProvider>
  );
}

export default App;
