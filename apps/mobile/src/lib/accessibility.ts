import { AccessibilityInfo } from 'react-native';

type Setting = 'reduceMotion' | 'screenReader';

const on: Record<Setting, boolean> = { reduceMotion: false, screenReader: false };
const keep = (setting: Setting) => (value: boolean) => {
  on[setting] = value;
};

void AccessibilityInfo.isReduceMotionEnabled().then(keep('reduceMotion'));
void AccessibilityInfo.isScreenReaderEnabled().then(keep('screenReader'));
AccessibilityInfo.addEventListener('reduceMotionChanged', keep('reduceMotion'));
AccessibilityInfo.addEventListener('screenReaderChanged', keep('screenReader'));

/** Whether the phone asks apps for less motion, right now. */
export const motionReduced = () => on.reduceMotion;
/** Whether VoiceOver is on, right now. */
export const voiceOverOn = () => on.screenReader;
