# KayKit 冒险者挂件来源

作者：Kay Lousberg。素材包：[KayKit - Character Pack : Adventurers](https://kaylousberg.itch.io/kaykit-adventurers) 的免费档 Free 2.0。

许可：[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)。压缩包里的 `License.txt` 写明 `License: (Creative Commons Zero, CC0)`，可以用于个人、教育和商业项目，署名不是必须的。原文件后半是作者的赞助者名单，所以没有复制进仓库。

下载：itch.io 页面的「Download Now」，选免费档，获取日期 2026-10-06。免费档压缩包共 13,024,345 字节，SHA-256 `abe48f4763fba0896bab486ee9e6d08ca6b5b3884b9601f235c8847ae94dc479`。护目镜、背包和药水瓶只在付费的 EXTRA 档里，这里没有用。

用到的网格：

| 文件 | 取自压缩包 | 网格 |
| --- | --- | --- |
| `wear-knight-helmet.glb` | `Characters/gltf/Knight.glb` | `Knight_Helmet`、`Knight_HelmetVisor` |
| `wear-bear-hat.glb` | `Characters/gltf/Barbarian.glb` | `Barbarian_BearHat` |
| `wear-sword.glb` | `Assets/gltf/sword_1handed.gltf` | 整件 |
| `wear-shield.glb` | `Assets/gltf/shield_badge_color.gltf` | 整件 |
| `wear-staff.glb` | `Assets/gltf/staff.gltf` | 整件 |
| `wear-wand.glb` | `Assets/gltf/wand.gltf` | 整件 |
| `wear-bow.glb` | `Assets/gltf/bow_withString.gltf` | 整件 |
| `wear-beer-mug.glb` | `Assets/gltf/mug_full.gltf` | 整件 |
| `wear-book.glb` | `Assets/gltf/spellbook_closed.gltf` | 整件 |

改动：从角色身上拆出单件、去掉骨骼，缩放、转向、定原点：头盔和熊帽按普通人的头（半径 0.34 的球加短发，眼睛在 y 0.02）做，戴在国王换上的模型头上时由 `person-wear.ts` 按 `PORTRAIT_HEAD` 放大抬高；手里的东西以拳头中心为原点。原来的渐变贴图换成每个部位一种平涂颜色（按面取贴图颜色，再换成办公室卡通配色），去掉贴图和贴图坐标，焊接重复顶点。没有增删面，头盔和熊帽的下沿往外张开了一点，让出圆脸。面罩是单独的节点 `visor`，原点在铰链上，绕 x 轴转就能合上。由 [`blender/scripts/build_wear.py`](../../../../blender/scripts/build_wear.py) 生成，重新生成的命令和挂法写在脚本开头。

| 文件 | 字节数 | SHA-256 |
| --- | ---: | --- |
| `wear-bear-hat.glb` | 29,836 | `296c6a20788ba2c5e49cbf95231f677bd171f9cec1126a81559dd84115edd880` |
| `wear-beer-mug.glb` | 11,944 | `fe9feddefa26f21991b2a9a93b58560a98d40a873ab654a4383b2e7987c03975` |
| `wear-book.glb` | 10,256 | `05bf940218878e36e5077a9c21c27f5f8b79e4b702a9e5231c7491820a971c5f` |
| `wear-bow.glb` | 16,412 | `64103a1013e6717bebbd055c5f868bc581d6d183464c77a258042683082de904` |
| `wear-knight-helmet.glb` | 17,844 | `7cca1ba451f2d03edcb7ec9bbb120b3060c434fe9d0d908f8d0955f590b04a5a` |
| `wear-shield.glb` | 9,020 | `ab459ff2ea5e6c5f48977a4622609be0df3870d5aa4ac25bc63831aa5cf0d7ba` |
| `wear-staff.glb` | 14,948 | `222a31d20e4a01abbb0f6089abd7b6c002a4cbfb42c62f42f8f9c60c8eb961b5` |
| `wear-sword.glb` | 8,132 | `c0a8c5d33393f2c679fc667412c4920ebe3688040c49920679bd01555a994ca7` |
| `wear-wand.glb` | 5,024 | `de2a49a6ec99544192d9e26e964e2fa68befb65a28b16c0d0d6fcc23037a36ff` |

合计：123,416 字节。
