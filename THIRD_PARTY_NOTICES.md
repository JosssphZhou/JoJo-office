# Third-party notices

JoJo-office builds on Web Dev Cody’s [agent-office](https://github.com/AgentSystemLabs/agent-office). Copyright © 2026 AgentSystemLabs. The [MIT license](LICENSE) includes the upstream copyright and permission notice.

The models, fonts, recordings and code below retain their own terms. Keep the relevant notices with any files you redistribute, including modified assets and renders.

## Models and renders

Two models use [Creative Commons Attribution 3.0](https://creativecommons.org/licenses/by/3.0/). Their credits also apply to screenshots and video that show them.

| Work | Files | Changes |
| --- | --- | --- |
| [Cat](https://poly.pizza/m/DJ9rpAhrh3) by **J-Toastie** | [Original model and notes](blender/sources/cat-toastie/SOURCES.md), [Kapi](src/client/models/cat-toastie.glb), [gallery render](src/client/features/showcase-wall/images/showcase-cat.webp) | The office keeps the mesh and rig, adjusts scale and orientation, smooths shading, thickens the tail, adds a silver tabby coat and animates the cat for office activities. |
| [Bicycle](https://poly.pizza/m/axc03j3xKfz) by **jeremy** | [Original model and notes](blender/sources/road-bike/SOURCES.md), [office bicycle](src/client/models/road-bike/road-bike.glb), [conversion notes](src/client/models/road-bike/SOURCES.md) | The conversion joins duplicate vertices, changes scale and orientation, and gives the wheels, cranks and pedals separate pivots. The renderer applies toon shading. |

The following models were released under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). Each linked inventory records the files used and how they were adapted.

| Creator | Source | Files and notices |
| --- | --- | --- |
| Kenney | [Furniture Kit](https://kenney.nl/assets/furniture-kit) | [Furniture](src/client/models/kenney-furniture/SOURCES.md), [kit license](src/client/models/kenney-furniture/LICENSE.txt), [additional books model](src/client/models/kenney/books.glb) and [license](src/client/models/kenney/License.txt) |
| Kay Lousberg | [KayKit Adventurers, Free 2.0](https://kaylousberg.itch.io/kaykit-adventurers) | [Nine wearable accessories](src/client/models/wear-kaykit/SOURCES.md) |
| iPoly3D | [LowPoly Glasses Pack](https://opengameart.org/content/lowpoly-glasses-pack) | [Four pairs of glasses](src/client/models/wear-glasses/SOURCES.md) |
| Quaternius | [Backpack](https://poly.pizza/m/vF7TuXCPDH), [Potion Bottle](https://poly.pizza/m/WJxYta4Z96), [Coin](https://poly.pizza/m/7IrL01B97W) | [Backpack and potion](src/client/models/wear-quaternius/SOURCES.md), [coin](src/client/models/quaternius-coin/SOURCES.md) |
| CreativeTrio | [Trophy](https://poly.pizza/m/fLy8KmmD1t) | [Honor wall trophy](src/client/models/honor-wall/SOURCES.md) |

The [Blender scripts](blender/scripts) also build project models, including the dogs, generic guard, counselor, office props and [six accessories](src/client/models/wear-primitives/SOURCES.md). The [counselor portrait](src/client/features/counselor/portrait.png) is a Blender render. The [courier](src/client/features/doraemon/model.ts) uses Three.js primitives. The [gallery notes](src/client/features/showcase-wall/images/SOURCES.md) describe all four in-world screenshots.

## Recordings

The teamwork clips, posters and animated previews in `docs/media` are recordings of JoJo-office with sample agents. The collaboration soundtrack and interaction sounds were synthesized for these clips. No external music samples were used. The model and render credits above apply to the footage.

Both [dog sounds](src/client/features/dog/audio/SOURCES.md) use [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) recordings from Freesound.

- `soft-bark.mp3` is a trimmed and filtered excerpt from [Barking Aldi Dog](https://freesound.org/people/qubodup/sounds/211607/) by qubodup.
- `tail-wag.mp3` combines short, filtered samples of [Rustle of rough fabric](https://freesound.org/people/dynamique/sounds/617019/) by dynamique and [Footsteps, patting](https://freesound.org/people/CloverCutieASMR/sounds/563734/) by CloverCutieASMR.

## Fonts and glyphs

The [web fonts](src/client/public/fonts) and [card fonts and extracted glyphs](src/client/cards/fonts) include the following works under the SIL Open Font License 1.1. Each notice includes copyright information and license text.

| Family | Bundled files | Authors and notices |
| --- | --- | --- |
| [Fredoka](https://github.com/hafontia/Fredoka-One) | `fredoka-latin.woff2`, `fredoka-latin-ext.woff2` | [The Fredoka Project Authors](src/client/public/fonts/Fredoka-OFL.txt) |
| [Sarasa Gothic](https://github.com/be5invis/Sarasa-Gothic) | `sarasa-term-sc-regular.woff2`, `sarasa-term-sc-bold.woff2` | [Renzhi Li and contributing projects](src/client/public/fonts/Sarasa-Gothic-OFL.txt) |
| [Departure Mono](https://departuremono.com/) | `departure-mono.woff2`, `departure-mono.ts` | [Helena Zhang](src/client/cards/fonts/DepartureMono-OFL.txt) |
| [Jersey 10](https://github.com/scfried/soft-type-jersey) | `jersey-10.ts` | [The Soft Type Project Authors](src/client/cards/fonts/Jersey10-OFL.txt) |
| [Fusion Pixel Font](https://github.com/TakWolf/fusion-pixel-font) | `cjk-pixel-10.ts` | TakWolf’s [Fusion Pixel](src/client/cards/fonts/CjkPixel10-OFL.txt) and [Ark Pixel](src/client/cards/fonts/CjkPixel10-ark-pixel-OFL.txt), Lee Minseo’s [Galmuri](src/client/cards/fonts/CjkPixel10-galmuri-LICENSE.txt) |

The CJK glyphs also carry the [BoutiqueBitmap9x9 and component font notices](src/client/cards/fonts/CjkPixel10-boutique-bitmap-9x9-OFL.txt) from Luke Liu and fancy type foundry. Those notices include separate terms for their source fonts.

### Whiteboard fonts in production builds

The [Vite plugin](vite.config.ts) copies 25 WOFF2 files from [Excalidraw 0.18.1](https://github.com/excalidraw/excalidraw/tree/v0.18.1/packages/excalidraw/fonts) into the build. These come from the npm dependency. The source tree contains no copies of these files. The plugin skips Xiaolai, which Excalidraw may request separately for CJK text.

| Fonts | Notices for the packaged versions |
| --- | --- |
| Assistant, Excalifont, Lilita One, Nunito and Virgil | SIL OFL 1.1. See the notices for [Assistant](https://github.com/hafontia/Assistant), [Excalifont](https://github.com/excalidraw/excalidraw/blob/v0.18.1/packages/excalidraw/fonts/Excalifont/index.ts), [Lilita One](https://github.com/google/fonts/blob/main/ofl/lilitaone/OFL.txt), [Nunito](https://github.com/google/fonts/blob/main/ofl/nunito/OFL.txt) and [Virgil](https://github.com/excalidraw/virgil/blob/main/LICENSE.md). |
| Cascadia Code 2005.150 | Microsoft Corporation. The font’s embedded license text (name ID 13) includes its OFL-based terms. See also [Microsoft’s license](https://github.com/microsoft/cascadia-code/blob/main/LICENSE). |
| Comic Shanns Mono | Shannon Miwa and contributors. The [MIT notice](https://github.com/excalidraw/excalidraw/blob/v0.18.1/packages/excalidraw/fonts/ComicShanns/index.ts) is also in the font metadata. |
| Liberation Sans 1.05 | Ascender Corporation. This version uses [GPL v2](https://www.gnu.org/licenses/old-licenses/gpl-2.0.html) with the [Liberation font exceptions](https://fedoraproject.org/wiki/Licensing/LiberationFontLicense). |

## Icons and code

- The [interface icons](src/client/ui/kit) use [Lucide](https://lucide.dev/) by Lucide Icons and Contributors (ISC) and [Feather](https://feathericons.com/) by Cole Bemis (MIT). Both [license texts](src/client/ui/kit/LICENSE-lucide.txt) are included.
- The [ping wheel, gestures and effects](src/client/features/ping) and the [optional local asset utility](scripts/ping-extract/extract.py) adapt [lolPing](https://github.com/darrenprx/lolPing). Copyright © 2026 Danrui Meng, [MIT license](scripts/ping-extract/lolPing-LICENSE). The default signals use [project SVG icons](src/client/features/ping/assets/SOURCES.md) and synthesized sound. External game artwork and recordings are excluded from this distribution.
- The [package manifest](package.json) and [lockfile](package-lock.json) identify the npm dependencies and resolved versions. Each package supplies its own licensing information.
