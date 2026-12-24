# Jujutsu Kaisen: Cursed Techniques — Shrine Arena

A 3D third-person action arena web game built with **Three.js, TypeScript, and Vite**, starting with **Ryomen Sukuna's Shrine (`御廚子`)** and designed around an extensible `CursedTechnique` registry for adding more cursed techniques.

## Features

- **Dismantle (`解`)**: Fire fast, directional flying crescent slashes from range (tap for alternating cuts, hold for a rapid barrage with twin cross-slashes).
- **Cleave (`捌`) — Close-Range Touch & Hold**: Close the distance to enemies or destructible concrete pillars, then **touch & hold** to wrap the target in a glowing crimson spiderweb grid and shatter them with adaptive armor-piercing damage.
- **Domain Expansion: Malevolent Shrine (`領域展開・伏魔御廚子`)**: Build the Domain meter to 100% to summon a 3D Malevolent Shrine monument and unleash a 10-second open-barrier storm of automatic slashes.
- **Wave Survival & Sandbox Dojo**: Battle escalating waves of Lesser Curses, Armored Special-Grades, and Shadow Stalkers, or practice freely in Sandbox Dojo with respawning dummies, destructible pillars, and instant spawners.
- **Mobile & Desktop Controls**: Built-in multi-touch virtual joystick, drag-to-look camera with soft aim-assist, ergonomic bottom-right action button arc (`解`, `捌`, `步`, `領域`), and a manual **Touch UI** toggle.

## Controls

| Action | Desktop | Mobile |
| --- | --- | --- |
| Move | `W A S D` / Arrow Keys | Left Virtual Joystick |
| Aim Camera | Mouse (Pointer Lock / Drag) | Drag open screen |
| Dismantle (`解`) | `Left Click` (tap / hold) | `解 SLASH` button (tap / hold) |
| Cleave (`捌`) | `Right Click` or `E` (hold in close range) | `捌 CLEAVE` button (hold when `HOLD!` glows) |
| Cursed Step (Dash) | `Shift` or `Space` | `步 STEP` button |
| Malevolent Shrine (`領域`) | `R` or `Q` at 100% Domain | `領域 SHRINE` button at 100% |

## Local Development

```bash
npm install
npm run dev
```

Run tests and production build:

```bash
npm test
npm run build
```
