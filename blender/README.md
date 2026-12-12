# Models made in Blender

Most of the office is built in code from boxes and spheres (`src/client/world/`). The things that are
modelled in Blender instead are each made by a Python script in `blender/scripts/`, never by hand: the
script is the source, and the `.glb` it writes to `src/client/models/` is its output. Change a model by
changing its script and running it again.

| File | What it is |
| --- | --- |
| `scripts/aokit.py` | The kit every script uses: shapes, one smooth skin, painted patches, rigs and clips, export, review renders |
| `scripts/build_<name>.py` | One model (or a small set), exported as `src/client/models/<name>.glb` |
| `scripts/build_dog.py`, `scripts/dog_breeds.py` | The office dog in every breed (the presets are in `dog_breeds.py`, 不理 is `corgi_long`), each exported as `src/client/models/dog-<breed>.glb` with the same bones, sockets, materials and clips |
| `scripts/build_cat_toastie.py`, `sources/cat-toastie/` | 卡皮 as the office has it: J-Toastie's low-poly cat (CC BY 3.0, see the folder's `SOURCES.md`) with clips keyed on its own bones and a silver tabby coat painted into a new texture, exported as `src/client/models/cat-toastie.glb` |
| `scripts/build_cat.py`, `scripts/cat_breeds.py`, `scripts/cat_geometry.py`, `scripts/cat_motion.py` | The cat before it, kept to switch back to (`CAT` in `src/client/features/cat/breeds.ts`): the chibi silver-tabby Maine Coon: fused skin, black ear tufts, white ruff and a twelve-bone plume tail, exported as `src/client/models/cat-maine.glb` |
| `scripts/build_wear.py` | The wardrobe's pieces (hats, glasses, a backpack, things to hold), each `src/client/models/wear-*/wear-<id>.glb` in the frame of the slot it goes in (what goes on the head fitted to everyone's own head). Most are pieces of CC0 packs it reads from your downloads (`--sources`, see the script and the folders' `SOURCES.md`), recoloured flat by material name; the rest it builds from a few shapes |

A helper only one model needs lives in that model's script. One that several need can join the kit, as a new
function: the kit's existing functions are what every script already counts on, so change them only with
every script rebuilt and checked.

## Running a script

Headless, from the repo root (Blender 5.2, `--factory-startup` so local settings don't matter):

```bash
blender --background --factory-startup --python blender/scripts/build_dog.py -- --shots
```

`-- --shots` also writes review renders (usually Workbench, outlined) to your temp folder's `ao-shots/` and prints
where. Several scripts can run headless at once; each is its own Blender.

Through the Blender MCP bridge instead, a script can be run and looked at live in the open Blender. There is
one Blender and one scene, and every build script clears it first, so only one session at a time should
drive it.

## What every model keeps to

These are what the office's code counts on. A model that breaks one looks wrong or doesn't show.

1. **Space.** Metres. Blender is Z up; the model faces **-Y**, which the exporter turns into **+Z**, the
   office's forward; its left is +X. Replacing something the office already builds in code, keep that
   builder's origin and footprint, so the code that places it, and its collider and interactable, stay
   as they are.
2. **Materials are names.** The office paints every material with its own toon material by the name it
   has in the `.glb` (`paintModel()` and `palette()` in `world/models.ts`), so the colours in a script are
   only for review renders. Use the colours the code already uses for that part, and give each colour its
   own name (`Body`, `Trim`, `Chrome`, ...). A name the code has no colour for comes out magenta.
3. **Moving parts are their own objects,** named in `snake_case`, with their origin at the pivot the code
   turns them about (`aokit.set_origin`). Everything that doesn't move joins into one object, so a prop is
   a draw call per material, not per part.
4. **Something that glows or changes colour** (a lamp, an LED strip, a display) gets a material name of
   its own, so the code can give just that part a material it animates.
5. **A surface the code paints a canvas on** (a screen, a sign) is its own object, UV mapped 0 to 1 across
   it, and the model is exported with `uvs=True`.
6. **Rigged and animated** models (the dog) use `aokit.armature`, bones named with underscores (three
   drops dots from names), clips from `aokit.key_clips`, and empties from `aokit.socket` where the code
   hangs things on them. Bones the code moves itself are left at rest in every clip.
7. **Budget.** A prop is a few thousand triangles at most, a creature about 12 thousand; keep materials
   to what the prop needs (each is a draw call).
8. **Smooth, not faceted.** Shapes that should read as one soft form melt together with `aokit.fuse`
   (a voxel remesh, smoothing, then even quads), and coloured patches on them are cut in with
   `aokit.paint` along smooth edges. Hard-edged things (cabinets, counters, cars' panels) stay as
   bevelled boxes and outlines, shaded flat or smooth as suits them.

## Checking it

- **Review renders** from the script (`-- --shots`), for shape and proportion.
- **The lab pages**, which draw a model with the office's own code, lights and outline:
  `src/client/lab/props.html?show=<name>` for props (add yours to `SHOW` in `props.ts`),
  `src/client/lab/dog.html` for the dogs, and `src/client/lab/wear.html?wear=<id,id>` for the wardrobe's
  pieces on the king (`&who=plain` on someone in their own clothes). A model the world is built with (read with `model(name)`) is marked
  `preload` in `world/models.ts`; one only some pages need loads with `loadModel(name)` instead. They run on the Vite dev server (`npx vite`), and
  `node src/client/lab/shot.mjs <url> <out.png>` screenshots one headless and prints what the page found.
- **A test** per model, `tests/<name>-model.test.ts`, reads the `.glb` with `tests/glb.ts` and checks what
  the code counts on: the node and material names it looks for, and its size and facing.

## 卡皮的建模与验收

办公室现在的卡皮是 J-Toastie 的低多边形猫（CC BY 3.0，原文件和来源在 `blender/sources/cat-toastie/`）。
`build_cat_toastie.py` 读入原文件，转成朝 -Y、鼻尖到尾尖 0.62 米、脚踩地面，尾巴加粗，平滑着色；
在它自己的 22 根骨头上逐帧摆出站、走、坐、睡、闻、跳、舔毛、伸懒腰八段动作，每段每帧都给每根骨头打关键帧；
再用智能展开给每个面单独的贴图位置，按每一点在猫身上的位置画银色虎斑、白胸白爪白口鼻、绿眼睛，写进一张 1024 的贴图；
最后整体放大 `MODEL_SCALE`（1.15）倍导出 `src/client/models/cat-toastie.glb`。

- 走路是快步：对角两条腿一起迈，一步 11 帧。落地的爪子跟着身体按 `WALK_SPEED` 往后滑，所以办公室按 `stride` 调快慢时爪子不打滑。
- 坐、睡、舔毛先把身体放到地上，再把穿进地面的腿或尾巴一点点抬起，最后保证整只猫最低点不低于地面。
- 眼睛是画在贴图上的，没有骨头。办公室用 `breeds.ts` 里的眼睑着色器眨眼，睡觉和呼噜时闭眼，眼睛的位置和大小要跟脚本里的 `EYE_AT`、`EYE_SIZE`、`MODEL_SCALE` 对上。
- 没有用体素融合，同一台机器上重跑结果一样，Mac 上直接跑：

```bash
AO_SHOTS=/tmp/cat-review blender --background --factory-startup --python blender/scripts/build_cat_toastie.py -- --shots --no-write
```

`--shots` 出贴图近景和每段动作的侧面、斜前审查图，同时打印每段动作有没有部位穿到地面以下。确认后去掉 `--no-write` 导出，再跑 `tests/cat-model.test.ts` 和 `tests/cat-pose.test.ts`。

下面是之前那只用 Blender 自己建的缅因猫，脚本和 `cat-maine.glb` 都留着，把 `breeds.ts` 里 `CAT` 那一行改成 `MAINE` 就换回去。

卡皮是大头短身的银色经典虎斑缅因猫。封闭曲面经 `aokit.fuse` 融合成连续的头颈、身体和四肢，
连续权重让头颈过渡平滑，短腿分别绑定大腿、小腿和爪；走路与伸懒腰时小腿会弯曲。
耳尖簇毛、三簇白色软胸毛与脸颊毛、粗中段尖尾和短而圆钝的顺毛尖保留 Q 版长毛轮廓。
整套模型在脚本中以脚底为原点缩至 0.69，办公室概览原有的 1.25 倍缩放不变；
同距平视时头顶约 0.6 米，接近员工眼睛高度。走路周期随体型取 14 帧，移动速度不变。
`cat_breeds.py` 定义比例与颜色，`cat_geometry.py` 生成曲面与顶点色，
`cat_motion.py` 定义骨架和动作，`build_cat.py` 负责组装、导出和渲染。
没有修改共用的 `aokit.py` 或柯基的脚本。

先出审查图，不覆盖模型：

```bash
AO_SHOTS=/tmp/cat-review blender --background --factory-startup --python-exit-code 1 --python blender/scripts/build_cat.py -- --shots --no-write
```

卡皮使用 Cycles CUDA 固定灯光、800×800 分辨率与正交镜头，渲染侧面、正面、斜前站姿，
以及斜前走、坐、睡、舔毛七张图。
确认轮廓、眼睛和尾巴之后，再不带 `--no-write` 导出。

导出只在 Windows 构建机的 WSL 里做，用 `~/opt/blender-5.2.2/blender-wsl`，加 `--threads 3`，
并用 `env -u DISPLAY -u WAYLAND_DISPLAY` 去掉显示变量。同一份脚本在 Mac 的 Blender 上融合出的皮肤网格不同，
顶点数和顶点位置都会变。脸上的额头 M 字纹和眼角线沿这台机器融合出的皮肤顶点画，每条线一个顶点宽。
换一种网格，这些线会散成一个个点。重建后和上一版 GLB 逐项比较，确认只有想改的部分变了。

当前模型有 14816 个三角面、39 根骨骼、6 个材质与 9 个动作。
动作名仍是 `stand`、`walk`、`sniff`、`sit`、`sleep`、`groom`、`stretch`、`purr`、`jump`。
`tail_1` 到 `tail_12` 连续控制尾巴，`lid_L` 和 `lid_R` 控制细弧形闭眼。
睡眠和呼噜动作把睁眼几何藏入头内，客户端在这些动作淡入淡出期间不再缩放眼睛。

毛色不使用独立色块：`CoatColor` 顶点色经 `Coat` 材质输出到 GLB 的 `COLOR_0`。
客户端给 `Coat` 单独克隆冷白色卡通材质并启用 `vertexColors`，保留浅银灰底色、细密黑色背纹与尾环、额头细线 M 字纹和两道眼角线，以及白色嘴边、下巴、胸腹和爪子。眼周不画虎斑纹。
猫的专用材质先调用办公室原有的灯光与天气着色，再把照明颜色向等亮度中性色混合 92%，
并以 1.65 倍补偿亮度。顶点色、明暗、阴影与雾仍然生效，全局灯光和其他材质不变。
这项补偿位于 `src/client/features/cat/world.ts`，因此 Blender 审查图仍使用原始毛色。
因此这里的毛色是上述“材质按名称重新着色”规则的例外。身体先生成封闭连续曲面，再用共用
`aokit.fuse` 融合、重画顶点色并重新赋予蒙皮权重。导出脚本和模型测试都限制三角面不超过 15,000。

真实办公室的无头浏览器检查：

```bash
AGENT_OFFICE_HOME=/tmp/cat-office AGENT_OFFICE_HERDR=1 node bin/agent-office.js --port 4690 --no-open
CAT_REVIEW_BROWSER=/path/to/chromium node blender/scripts/review_cat.mjs http://127.0.0.1:4690 /tmp/cat-office-shots
```

先运行 `npm run build`。截图脚本使用真实办公室页面与 GLB 加载器；全景保留服务端状态，
近景通过客户端姿态样本把猫放在真实桌面上，逐一检查八种动作。它还拦截一次猫模型请求，
确认加载失败不会让办公室页面失效。输出包括截图、姿态样本和 `浏览器验证.json`。
这项检查不代替服务端自主行为或按 E 抚摸的完整交互验收。完成后关闭自己的测试服务。

`tests/cat-model.test.ts` 检查模型契约；`tests/cat-pose.test.ts` 用实际 GLTFLoader 和
AnimationMixer 检查顶点渐变、睡眠眼睛位置与贴地高度。更改脚本与 GLB 后一起运行。

## 不理的长毛与验证

`dog_longhair.py` 只用于 `corgi_long`。弯曲毛束构成耳缘流苏、毛领和白围兜。
腹部裙毛与后腿裤毛使用连续网格，宽软的圆润边缘轻微起伏；尾巴是一团封闭的蓬松体积。
这些长毛使用现有骨骼，不增加毛发纹理或材质数量。
身体顶点色使用 `LongCoat`，导出为 `COLOR_0`。客户端 `features/dog/coat.ts`
保留渐变，并按用户选择的毛色重新着色。其他品种使用原有材料。

先审查，不覆盖模型：

```bash
AO_SHOTS=/tmp/buli-review blender -b --factory-startup --threads 3 --python-exit-code 1 --python blender/scripts/review_dog_longhair.py
```

指定 `-- --baseline /path/to/original.glb`，用相同灯光和镜头渲染旧模型。
脚本输出正面、侧面和趴姿。确认后，只导出不理：

```bash
blender -b --factory-startup --threads 3 --python-exit-code 1 --python blender/scripts/build_dog.py -- --breed corgi_long
npm run typecheck
npm test
npm run build
```

在独立数据目录和端口查看真实办公室：

```bash
AGENT_OFFICE_HOME=/tmp/buli-office AGENT_OFFICE_HERDR=1 node bin/agent-office.js --port 4691 --no-open
node blender/scripts/review_dog_longhair.mjs http://127.0.0.1:4691 /tmp/buli-office-shots
```

无头浏览器使用已安装的 Chromium，也可通过 `DOG_REVIEW_BROWSER` 指定可执行文件。
全景和实时近景使用服务端数据。九个动作的近景使用休息区里的客户端姿态样本，
临时摘下节日装饰并隐藏名称和气泡，便于看清毛发。站立和趴姿另存纯侧面近景，核对腹部、裤毛与尾巴的连续轮廓。
样本不改服务端状态。检查还覆盖换毛色、切换品种、
模型请求失败后办公室继续显示，以及刷新后模型恢复。Herdr 旁观模式不能抚摸，
这项验证不代表完成了原生模式的按 E 抚摸测试。结束后关闭自己的测试服务。

`tests/dog-longhair.test.ts` 使用真实 GLTFLoader 和 AnimationMixer 检查顶点渐变、
耳缘毛量、蒙皮权重及九种动作的贴地高度。原有 `dog-model.test.ts` 继续检查所有品种的
28 根骨骼、4 个挂点、9 个动作、9 个材质及 12,000 个三角面的预算。

## Git

Commit the script and the `.glb` together. Two runs of a script make the same model but not the same
bytes (the exporter's triangle order varies), so commit a `.glb` only when the model changed.
