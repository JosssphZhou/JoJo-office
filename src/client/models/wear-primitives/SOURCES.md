# 自制挂件

派对帽、礼帽、贝雷帽、厨师帽、心形眼镜和单片镜都是办公室自己做的，没有第三方素材，许可和本仓库相同。

先查过现成的：Poly Pizza 上的礼帽都是 CC-BY 3.0，没有 CC0 的；派对帽、贝雷帽、厨师帽搜不到 CC0 的；LowPoly Glasses Pack 的 29 款里没有心形眼镜和单片镜。所以照圣诞帽、巫师帽（`src/client/world/costumes.ts`）的做法，每件用几个基本体搭成：圆锥、圆柱、圆环、椭球和旋转体。尺寸按普通人的头做，戴在国王的模型头上时由 `person-wear.ts` 按 `PORTRAIT_HEAD` 放大抬高。由 [`blender/scripts/build_wear.py`](../../../../blender/scripts/build_wear.py) 生成，重新生成的命令和挂法写在脚本开头。

| 文件 | 字节数 | SHA-256 |
| --- | ---: | --- |
| `wear-beret.glb` | 21,032 | `a02f61eb5ed39bf848cb6d839f73f5d742913ef8315ffe5d3bc12a1ff0c6da02` |
| `wear-chef-hat.glb` | 39,940 | `11764e83c488279c40aabd5dbef48183aefac5bdb98242cb4611d339a21660c5` |
| `wear-heart-glasses.glb` | 14,936 | `f653d3386978007ce38fe65e367ecf0b5c987a5989d09231a4de67b72865d51e` |
| `wear-monocle.glb` | 15,816 | `9545b5600391b4c78d0dbb19839a657bd73940b5488b7aa54eb9403925a3a6fa` |
| `wear-party-hat.glb` | 20,304 | `5dcaa89ad52a41b1f473be25ede27dbfbc3151d9b4528da7783bfd4bf00deace` |
| `wear-top-hat.glb` | 18,516 | `c4e733dd87489feaef9eb43e7e360a7966802c4f15e29451c7ad8643e174395d` |

合计：130,544 字节。
