# CargoDeed design system

Engineer's blueprint on white paper: a calm, light interface where structure comes from hairlines and spacing, and one deep-teal accent carries every action. Adapted from the Prisma style in [Refero Styles](https://styles.refero.design/style/8e9e585f-5ad4-4273-8418-e1f82cdb51cf), recoloured to the CargoDeed logo.

Theme: light. Max width 1200px. Base unit 4px.

## Colors

| Name | Hex | Role |
|---|---|---|
| Paper | `#ffffff` | Page canvas, cards, nav |
| Bone | `#f3f4f6` | Secondary surfaces, terminal panels, table heads |
| Mist | `#e2e8f0` | Every hairline: borders, dividers, inputs |
| Carbon Ink | `#1d242f` | Headings, logo wordmark |
| Graphite | `#111827` | Body text |
| Slate | `#6b7280` | Secondary text, labels |
| Fog | `#9ca3af` | Placeholders, disabled |
| Deed Teal | `#0f5e59` | The only accent: primary buttons, links, active states, icons |
| Deep Teal | `#0b4a46` | Hover and pressed on teal |
| Teal Wash | `#ecf5f4` | Icon tiles, selected rows, success-adjacent fills |
| Signal Green | `#15803d` on `#ecfdf3` | Verified, accepted, match |
| Signal Amber | `#a16207` on `#fefce8` | Pending, offer open |
| Signal Red | `#b42318` on `#fef3f2` | Refused, mismatch, error |

Teal is never used for headings or body copy, and never as a large surface. No second chromatic accent. No gradients.

## Typography

| Role | Font | Size | Weight | Line height | Tracking |
|---|---|---|---|---|---|
| Display | Mona Sans | 56 to 64px | 700 | 1.08 | -0.02em |
| H1 page | Mona Sans | 40px | 700 | 1.15 | -0.015em |
| H2 section | Mona Sans | 36px | 700 | 1.15 | -0.015em |
| H3 card | Mona Sans | 18 to 22px | 650 | 1.3 | -0.01em |
| Lead | Inter | 18px | 400 | 1.6 | 0 |
| Body | Inter | 16px | 400 | 1.5 | 0 |
| UI / button | Inter | 14 to 15px | 500 to 600 | 1 | 0 |
| Label | Inter | 12px | 600 | 1.3 | 0.06em, uppercase |
| Code, hashes, addresses | JetBrains Mono | 13 to 14px | 400 | 1.5 | 0 |

Inter uses the `cv01`, `cv02`, `cv06`, `cv07`, `cv08`, `cv10` features. Display weights stay at 650 or above.

## Spacing and radius

Spacing scale: 4, 8, 12, 16, 24, 32, 40, 48, 80, 104. Section gap 80px (104px on the landing page). Card padding 24px. Element gap 8px.

Radius: buttons, inputs, nav items and icon tiles 6px; cards, code and terminal panels 10px. Never above 16px. No pill buttons; status tags use 6px.

## Elevation

Flat. The only shadow is `0 1px 2px rgba(0,0,0,0.04)` on cards. Separation comes from 1px Mist borders and Bone surfaces.

## Components

- **Nav**: white, 64px, 1px Mist bottom border, logo left, links next to it, network status right. Active link is teal text on Teal Wash.
- **Primary button**: Deed Teal fill, white text, Inter 15px 600, 6px radius, 10px 16px padding, Deep Teal on hover, no shadow.
- **Secondary button**: white, 1px Mist border, Carbon Ink text, 6px radius.
- **Card**: white, 1px Mist border, 10px radius, 24px padding, the single shadow.
- **Terminal panel**: Bone fill, 1px Mist border, 10px radius, JetBrains Mono, for transaction hashes and command output.
- **Status tag**: 6px radius, 12px 600 text on the signal wash of its state.
- **Data row**: label in Slate 12px uppercase above a Graphite value; hashes in mono.

## States

Every view that reads the chain has three states: loading (a quiet skeleton in Bone), empty (one sentence on why, and what to do), and error (a human sentence in the product voice, never a status code or endpoint, with a retry button). Unknown routes show a branded not-found page.

## Layout

Centered 1200px container. Landing page: hero split 50/50 (copy, live deed), figures strip, then sections of 3- or 4-column card grids separated by hairline rules. App pages: page header, one toolbar, then content. The footer appears on the landing page only. No wallet connect, no stock photography, no generated imagery.

## Motion

Short and quiet: 150ms colour transitions on interactive elements; content reveals fade up 12px over 500ms with a soft ease, once per element. Nothing loops.
