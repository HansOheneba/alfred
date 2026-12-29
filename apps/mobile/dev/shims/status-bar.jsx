import { useEffect } from 'react';

const shown = [];

/** Colours the drawn clock. The one shown last wins, as on the phone. */
function draw() {
  const { style, hidden } = shown.at(-1) ?? {};
  const phone = document.querySelector('#phone');
  if (!phone) return;
  const dark = matchMedia('(prefers-color-scheme: dark)').matches;
  const light = { light: true, 'light-content': true, dark: false, 'dark-content': false, inverted: !dark }[style];
  phone.style.setProperty('--clock', light === undefined ? '' : light ? '#fff' : '#000');
  phone.toggleAttribute('data-hidden', Boolean(hidden));
}

/** Both Expo's (`style`) and React Native's (`barStyle`). */
export function StatusBar({ style, barStyle, hidden }) {
  useEffect(() => {
    const mine = { style: style ?? barStyle, hidden };
    shown.push(mine);
    draw();
    return () => {
      shown.splice(shown.indexOf(mine), 1);
      draw();
    };
  }, [style, barStyle, hidden]);
  return null;
}

const base = { style: undefined, hidden: false };
shown.push(base);
export function setStatusBarStyle(style) {
  base.style = style;
  draw();
}
export function setStatusBarHidden(hidden) {
  base.hidden = hidden;
  draw();
}
export const useVerticalBarEdgeIOS = () => null;
Object.assign(StatusBar, {
  setStyle: setStatusBarStyle, setBarStyle: setStatusBarStyle, setHidden: setStatusBarHidden,
  getVerticalBarEdgeIOS: () => null, setVerticalBarBehaviorIOS: () => undefined,
});

export default StatusBar;
