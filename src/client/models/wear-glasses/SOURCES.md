# 眼镜挂件来源

作者：iPoly3D。素材包：[LowPoly Glasses Pack](https://opengameart.org/content/lowpoly-glasses-pack)（OpenGameArt，29 款眼镜）。

许可：[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)，页面的 License(s) 一栏写的是 CC0。压缩包里没有单独的许可文件。

下载：[lowpoly_glasses.zip](https://opengameart.org/sites/default/files/lowpoly_glasses.zip)，获取日期 2026-10-06，共 1,896,417 字节，SHA-256 `002eaec3b6bb2feeb3150e2781a6c949563004967a2d818a8e722c4083584932`。用的是压缩包里的 `LowPoly Glasses Pack.blend`。

| 文件 | 取自 | 说明 |
| --- | --- | --- |
| `wear-round-glasses.glb` | `glasses3.001` | 圆框，去掉了镜片，眼睛露出来 |
| `wear-square-glasses.glb` | `glasses19.001` | 方框，去掉了镜片 |
| `wear-aviators.glb` | `glasses4.001` | 飞行员墨镜，保留深色镜片 |
| `wear-goggles.glb` | `glasses25.001` | 滑雪护目镜，代替 KayKit 付费档里的护目镜 |

包里没有心形眼镜和单片镜，这两件在 `../wear-primitives/` 用基本体做。

改动：缩放到普通人的脸宽（眼睛在左右 0.12、高 0.02），镜框放在眼睛前面，镜腿往外张开，护目镜的绑带前后收短、两侧往外让开头；戴在国王的模型头上时由 `person-wear.ts` 按 `PORTRAIT_HEAD` 放大抬高。材质换成按名字的平涂颜色。由 [`blender/scripts/build_wear.py`](../../../../blender/scripts/build_wear.py) 生成，重新生成的命令和挂法写在脚本开头。

| 文件 | 字节数 | SHA-256 |
| --- | ---: | --- |
| `wear-aviators.glb` | 36,232 | `205fe8c3dbe86247d6f8e338042a6b7ecad6b74fe711d8252a5ff1bfc0a866a3` |
| `wear-goggles.glb` | 21,136 | `ed69e2aeeff17c1a4eb650a315e1494d6c35a26db464221dc63f6d3c250c6a55` |
| `wear-round-glasses.glb` | 32,144 | `eef816d6e7ab99b6d8ddd768008d38e06ae05278c634c8e16caeaf3b3d602a7b` |
| `wear-square-glasses.glb` | 29,296 | `320fb61aa8bc8e5cfdac0d59185a547cf4a364308b330dca92a83249be473b15` |

合计：118,808 字节。
