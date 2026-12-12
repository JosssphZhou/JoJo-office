# Quaternius 挂件来源

作者：Quaternius。两件都从 Poly Pizza 下载，单件页面的许可写的是 CC0 1.0（[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)）。获取日期 2026-10-06。KayKit 免费档里没有背包和药水瓶，所以用这两件代替。

| 文件 | 页面 | 下载的文件 | 字节数 | SHA-256 |
| --- | --- | --- | ---: | --- |
| `wear-backpack.glb` | [Backpack](https://poly.pizza/m/vF7TuXCPDH) | `https://static.poly.pizza/2eb5178b-0c98-4a0d-b0ea-ad8925525d1e.glb` | 217,084 | `404af15a4bc0a955d9d8133d16de7a4b900663f3a11f5364624ab8e7e9b6f68a` |
| `wear-potion.glb` | [Potion Bottle](https://poly.pizza/m/WJxYta4Z96) | `https://static.poly.pizza/7cee3dd7-29f1-4ec7-b57b-cecc748860f7.glb` | 32,444 | `3b797074b292e476cf9158c15284a463a08ab53cb29c46b3bc542473857fe057` |

改动：缩放、转向、定原点，材质换成按名字的平涂颜色，焊接重复顶点。药水瓶原来是空玻璃瓶，玻璃那部分涂成粉色药水。背包贴着普通人的背做；国王的披风在时，`person-wear.ts` 的 `KING_CAPE_BACK` 把背后槽位往后挪、上沿往前倾 30 度，搭在披风上。由 [`blender/scripts/build_wear.py`](../../../../blender/scripts/build_wear.py) 生成，重新生成的命令和挂法写在脚本开头。

改动后的文件：

| 文件 | 字节数 | SHA-256 |
| --- | ---: | --- |
| `wear-backpack.glb` | 78,108 | `f90cdf78ebed7310308183f4174e5df09f45da16e1c9760fff01f508fd84c492` |
| `wear-potion.glb` | 25,860 | `870003fd15463c5332198118a5930a21a1f5471c568d255e3c41e4b6cda2e53e` |

合计：103,968 字节。
