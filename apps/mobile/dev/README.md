# Pictures of the iPhone app

Opens the app in a private Chrome, signed in with made-up data. No Xcode, no server, no cost.

```bash
cd apps/mobile
node dev/shoot.mjs --route /activity --scenario full --scheme dark --out activity.png
node dev/shoot.mjs --route /,/dashboard,/budgets --scheme both --out pictures/
```

| Option | What it does |
| --- | --- |
| `--route /a,/b` | Screens. `/` is chat. `/sign-in` opens signed out. |
| `--scenario` | `full` (default), `empty`, `first-day`, `problem` (automated logging broke), `error` (nothing loads) |
| `--scheme` | `light` (default), `dark`, `both` |
| `--out` | A `.png` for one picture, else a folder: `budgets-dark.png` |
| `--tap "Edit"` | Taps the front thing with that label or text |
| `--type "45"`, `--scroll 600`, `--wait 500` | Type, scroll down, pause. Steps run in the order given, on every route. |
| `--height 2400` | A taller phone, to see a whole screen at once |
| `--bare` | No status bar or home indicator |
| `--motion` | Lets things animate. Reduce Motion is on otherwise. |
| `--ask-ai` | Signs in as someone who hasn't let AI have their data, so sending anything opens the sheet that asks |
| `--phone empty` | What the shortcut on the phone last did with a payment text: `empty`, `key_rejected`, `signed_out`, or `needs_ai:3` for three that wait for AI |
| `--signed-out` | Any route, without signing in |
| `--stop` | Stops the server. It also stops after 20 quiet minutes. |

Pictures are 390 by 844 at 2x, with safe areas of 54 and 34, set to Ghana. The first takes about 20 seconds, later ones 4 to 7. The app is rebuilt only when `src/`, `assets/` or
`dev/shims/` changed. Lines starting with `!` are problems the page hit, and the command then ends with an error.

To look around by hand: `node dev/mock-api.mjs`, then open the address it prints. Any password or code signs you in
(`wrong` and `000000` don't). `ama.mensah+empty@example.com` signs in to `empty`, and so on.

Each worktree has its own port. Set `ALFRED_MOCK_PORT` to choose one, `CHROME` for another browser, and `MOCK_NOW`
for another day (`MOCK_NOW=2026-12-18T18:40:00Z`; run `--stop` first). The day is Saturday 26 December 2026.

## Changing the data

Each area has a file in `dev/data/`: account, budgets, categories, chat, logging, milestones, overview, payments,
settings, whats-new. A file exports:

- `seed(scenario, world)`: its data for a scenario. Every sign-in gets a fresh copy.
- `routes`: `'GET /api/thing': ({ world, url, body }) => ({ ok: true })`. Return `[409, { ok: false }]` for a status.

A new file also goes in `AREAS` in `dev/mock-api.mjs`. In chat, say a kind (`donut`, `notice-pending`, `saved`) and
Alfred answers with it; the kinds are in `dev/data/chat.mjs`. "fail" fails once, then works on Retry.

## What isn't the real thing

`dev/shims/` stands in for native parts browsers lack: the tab bar, sheets, alerts, switches, date pickers, charts and
secure storage. The part that sends payment texts is there only with `--phone`. Glass is a plain blur. Icons are real SF Symbols, drawn by macOS. Something new from `@expo/ui/swift-ui` needs a stand-in in
`dev/shims/swift-ui.jsx`. Haptics and the camera can't be tried here. The iPhone build never sees `dev/`.
