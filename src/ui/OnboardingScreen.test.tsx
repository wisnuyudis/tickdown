/**
 * @format
 */

import React from 'react';
import { Text } from 'react-native';
import ReactTestRenderer from 'react-test-renderer';

import type { OnboardingReason } from '../client/onboarding';
import { OnboardingScreen } from './OnboardingScreen';
import { light } from './theme';

function render(reason: OnboardingReason) {
  const onDone = jest.fn();
  let tree!: ReactTestRenderer.ReactTestRenderer;
  ReactTestRenderer.act(() => {
    tree = ReactTestRenderer.create(
      <OnboardingScreen reason={reason} palette={light} dark={false} onDone={onDone} />,
    );
  });
  return {
    text: tree.root
      .findAllByType(Text)
      .flatMap(node => node.props.children)
      .join(' '),
    // Found by prop rather than by type: React Native exports Pressable
    // wrapped in memo/forwardRef, so the rendered node's type is not the
    // component this file could import.
    press: () =>
      ReactTestRenderer.act(() =>
        tree.root
          .findAll(node => node.props.accessibilityRole === 'button')
          .find(node => typeof node.props.onPress === 'function')!
          .props.onPress(),
      ),
    onDone,
  };
}

describe('OnboardingScreen', () => {
  it('introduces the app on a fresh install', () => {
    const { text } = render('install');

    expect(text).toContain('Tickdown');
    expect(text).toContain('Get started');
    expect(text).toContain('working hours');
  });

  it('reassures rather than introduces on an update', () => {
    const { text } = render('update');

    expect(text).toContain('Updated');
    expect(text).toContain('Continue');
    // The one thing somebody opening an updated app wants to know.
    expect(text).toContain('where you left them');
  });

  it('hands control back when the button is pressed', () => {
    const { press, onDone } = render('install');

    press();

    expect(onDone).toHaveBeenCalledTimes(1);
  });
});
