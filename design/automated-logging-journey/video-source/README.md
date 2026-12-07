Re-render: `npm i --no-save --prefix /tmp/pw playwright-core && NODE_PATH=/tmp/pw/node_modules node render.cjs light && NODE_PATH=/tmp/pw/node_modules node render.cjs dark` (writes the MP4s and posters to `public/guides/automated-logging/ios27/`; timing lives in `index.html`, open it with `?theme=dark` to preview).

The video follows the short flow: "Open Shortcuts" opens the Send to Alfred editor, and the Message trigger is added straight to that shortcut (Search → Automation → Message → Sender → Message → Balance → › → Confirm Before Run off → ‹).

The Send to Alfred editor (header, Receive, Text and Match blocks) and the library's Send to Alfred tile are HTML/CSS in `index.html`, matched to `../references/ios27-send-to-alfred-with-trigger.webp`. The trigger card, sheets, menu and keyboard are Figma art in `assets/`, clipped and moved under the Receive block.
Art in `assets/` comes from the Figma storyboard via `figma-clones.js` (temporary clones, exported at 2x on black and on white) and `matte.cjs` (recovers the transparency). The video uses s1, s3sheet, s3list, s4, s5menu, s6empty, s7sheet, s9, s10 and kb.
