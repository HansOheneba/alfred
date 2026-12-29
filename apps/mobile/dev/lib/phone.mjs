import { START } from '../data/clock.mjs';

/** What the browser needs to pass for the phone: its clock, safe areas, status bar and home indicator. */
export const PHONE = { width: 390, height: 844, top: 54, bottom: 34 };

const icon = (name, width) => `<i style="width:${width}px;-webkit-mask-image:url(/__symbol/${name}@semibold.png)"></i>`;

export const HEAD = `
<style>
  html, body { overscroll-behavior: none; }
  ::-webkit-scrollbar { display: none; }
  textarea, input { outline: none; }
  svg { font-family: system-ui; }
  #phone { position: fixed; inset: 0; z-index: 1000; pointer-events: none; font: 600 17px system-ui; color: #000; }
  #phone b, #phone span { color: var(--clock, inherit); }
  #phone[data-hidden] :is(b, span) { display: none; }
  #phone b { position: absolute; top: 18px; left: 51px; font-weight: 600; }
  #phone span { position: absolute; top: 22px; right: 32px; display: flex; gap: 6px; align-items: center; }
  #phone i { height: 13px; background: currentColor; -webkit-mask: center / contain no-repeat; }
  #phone u { position: absolute; bottom: 8px; left: 50%; width: 139px; height: 5px; margin-left: -70px; border-radius: 3px; background: currentColor; }
  @media (prefers-color-scheme: dark) { #phone { color: #fff; } }
</style>
<script>
  (() => {
    window.__PHONE__ = ${JSON.stringify(PHONE)};
    const RealDate = Date, shift = ${START} - RealDate.now();
    window.Date = class extends RealDate {
      constructor(...given) { given.length ? super(...given) : super(RealDate.now() + shift); }
      static now() { return RealDate.now() + shift; }
    };
  })();
</script>`;

export const BODY = `<div id="phone" aria-hidden="true"><b>9:41</b><span>${icon('cellularbars', 18)}${icon('wifi', 17)}${icon('battery.100percent', 27)}</span><u></u></div>`;
