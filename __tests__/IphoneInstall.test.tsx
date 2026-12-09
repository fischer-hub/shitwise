import {expect, it} from '@jest/globals';
import React from 'react';
import renderer, {act} from 'react-test-renderer';
import IphoneInstall from '../src/trips/IphoneInstall';

function visit(userAgent: string, standalone = false) {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const settings = new Map<string, string>();
  const address = new URL(
    'https://fischer-hub.github.io/shitwise/#invite=test',
  );
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      navigator: {userAgent, standalone},
      location: address,
      matchMedia: () => ({matches: false}),
      sessionStorage: {
        getItem: (key: string) => settings.get(key),
        setItem: (key: string, value: string) => settings.set(key, value),
      },
    },
  });
  const cleanUp = () => {
    if (descriptor) {
      Object.defineProperty(globalThis, 'window', descriptor);
    } else {
      Reflect.deleteProperty(globalThis, 'window');
    }
  };
  return {address, cleanUp};
}

it('keeps the invite fragment when an iPhone guest continues to the app', () => {
  const {address, cleanUp} = visit('Mozilla/5.0 (iPhone)');
  try {
    let view!: renderer.ReactTestRenderer;
    act(() => {
      view = renderer.create(
        <IphoneInstall>
          <div>Join the trip</div>
        </IphoneInstall>,
      );
    });
    const button = view.root.findByType('button');
    expect(button.children).toContain('Continue to invite');
    act(() => button.props.onClick());
    expect(view.root.findAllByType('button')).toHaveLength(0);
    expect(view.root.findByType('div').children).toContain('Join the trip');
    expect(address.hash).toBe('#invite=test');
    act(() => view.unmount());
  } finally {
    cleanUp();
  }
});

it('skips the installation guide when launched from the iPhone Home Screen', () => {
  const {cleanUp} = visit('Mozilla/5.0 (iPhone)', true);
  try {
    let view!: renderer.ReactTestRenderer;
    act(() => {
      view = renderer.create(
        <IphoneInstall>
          <div>Timetable</div>
        </IphoneInstall>,
      );
    });
    expect(view.root.findAllByType('button')).toHaveLength(0);
    expect(view.root.findByType('div').children).toContain('Timetable');
    act(() => view.unmount());
  } finally {
    cleanUp();
  }
});
