import { useCallback, useEffect, useState } from 'react';

import { completeOnboarding, pendingOnboarding, type OnboardingReason } from '../client/onboarding';

/**
 * Decides whether onboarding has anything to say this launch, and gets out of
 * the way once it has been seen.
 *
 * `reason` is null both while the answer is still being worked out and when
 * there is nothing to show, so the app renders normally in either case. That
 * is deliberate: the check reads AsyncStorage and the app version, which takes
 * a frame or two, and flashing onboarding at someone who has already seen it
 * would be worse than showing it a frame late.
 */
export function useOnboarding() {
  const [reason, setReason] = useState<OnboardingReason | null>(null);

  useEffect(() => {
    let alive = true;
    pendingOnboarding().then(pending => {
      if (alive) {
        setReason(pending);
      }
    });
    return () => {
      alive = false;
    };
  }, []);

  /**
   * Dismisses immediately and claims the identifier in the background.
   *
   * Not awaited on purpose. Claiming means a round trip to Firestore, which is
   * up to ten seconds on a bad connection, and there is nothing to show for
   * the wait — the identifier is invisible to the user, who asked for nothing
   * and is only trying to get into the app. Failure is already handled: the
   * onboarding flag is written last and only on success, so an install that
   * could not reach Firestore simply sees this screen again next launch.
   */
  const finish = useCallback(() => {
    setReason(current => {
      if (current) {
        completeOnboarding(current).catch(() => {
          // completeOnboarding swallows its own failures; this is only here so
          // an unforeseen one cannot become an unhandled rejection.
        });
      }
      return null;
    });
  }, []);

  return { reason, finish };
}
