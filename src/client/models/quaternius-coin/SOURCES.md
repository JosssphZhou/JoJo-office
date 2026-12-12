# Quaternius 金币来源

作者：Quaternius。从 Poly Pizza 下载，模型页面的许可写的是 CC0 1.0（[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)）。获取日期 2026-10-06。用在大厅的金币罐里（罐里的硬币、落进罐子和飞进扭蛋机投币口的硬币），见 [金币扭蛋](../../../../docs/金币扭蛋.md)。

| 文件 | 页面 | 下载的文件 | 字节数 | SHA-256 |
| --- | --- | --- | ---: | --- |
| `gacha-coin.glb` | [Coin](https://poly.pizza/m/7IrL01B97W) | `https://static.poly.pizza/b39a14ae-3c2f-4b28-ad1d-79d457f9b8b1.glb` | 22,304 | `7163e6e639c6f7251cd8eef817a64c3038c9a6ce45668b177cc5c65ea45c0a6b` |

没有修改二进制模型，只改了文件名：前缀 `gacha-` 让局域网访客入口的模型名单（`src/server/lan-visitor/http.ts`）认得它。模型是一个网格、一个金色材质，没有贴图。运行时取它的网格，平放、缩到 7.5 厘米宽，换成办公室的金色卡通材质（和派活机吐的金币同一种颜色），罐里的硬币用实例化网格一次画完（`src/client/features/gacha/jar.ts`）。
