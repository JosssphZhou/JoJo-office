# Kenney 家具素材来源

作者：Kenney。素材包：[Furniture Kit](https://kenney.nl/assets/furniture-kit)。

许可：[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)。原始许可文件保存在 [LICENSE.txt](LICENSE.txt)，允许商业使用与修改。

下载地址：[作者发布的 ZIP](https://kenney.nl/media/pages/assets/furniture-kit/440e0608a4-1677580847/kenney_furniture-kit.zip)。获取日期：2026-10-02。网页显示 1.0，压缩包中的许可标题写作 Furniture Kit (2.0)，这里保留原文。

以下文件直接复制自压缩包的 `Models/GLTF format/`，没有修改二进制模型。运行时统一调整原点、等比缩放，并改用办公室现有的卡通材质。木色、青绿色和奶黄色与原家具配色协调。没有添加外部纹理或远程加载地址。

| 文件 | 字节数 | SHA-256 |
| --- | ---: | --- |
| `bookcaseOpenLow.glb` | 11,520 | `6d4d625faf977a2dbf155f1313cd32c6310e463114a1cd4c08cb9f80a5fb1d75` |
| `bookcaseClosedDoors.glb` | 22,644 | `ff33f535acdb1825c0e958a293642b39665adcae0b1317b650e83d2bb687f4e2` |
| `books.glb` | 6,864 | `b8dc56e5d29f6fc1f4727fccb1b9642627fee9942c48060a00034e98df02701c` |
| `chair.glb` | 10,756 | `c8a11eec93e89e31250ba91afc1b8d56c3bec7ae86640fd1239f595ff4180883` |
| `coatRackStanding.glb` | 13,288 | `d8231c22dab63ceb9fc8678f6c8ceafc62afa8726b51a73b4ce349043d3cdc91` |
| `desk.glb` | 15,048 | `0164fe828f028b321730fb8c74502e353583f751be74da1682d42fff7d3c5a42` |
| `kitchenBlender.glb` | 18,728 | `f471defb5b2b1cf3b949a1a8aaef0a8b727afe662b0815068cf4e963325a3c1f` |
| `lampRoundFloor.glb` | 6,600 | `50fe1b5b588edf15bfa9cc880f71a02a4fda6036350b24733d0ef4de5cc5e908` |
| `lampRoundTable.glb` | 6,604 | `75bb644caaa3da003b4fcad7a931722dd61cd2858aab70cf660021d5061fa1b2` |
| `plantSmall1.glb` | 8,224 | `2b9c022feb47be857b2c4fdc29f36522766ba9b70c578c31d7c05d71b4377d15` |
| `plantSmall2.glb` | 12,996 | `d7c8ff42c66dd4f9238a73570549813d1ca6c5f6f661d7af9cb764c4fce314b9` |
| `plantSmall3.glb` | 8,424 | `1aa38b1b22bd19fa4f9f3abd8c4cbf50da2d6fa721cf1f9aa4d80bb89b1bef94` |
| `pottedPlant.glb` | 7,576 | `5b760eda2766f75fda36b2c5df652a1662f82981ef64cd8fa7fe7bcd386b3a15` |
| `rugRound.glb` | 10,164 | `c4cdc8f51ed2dbfb853b147521ed40e995307392fd3b19045b2203ea50f376db` |
| `sideTable.glb` | 8,800 | `8227810584f7d37582e4e9ec821c56f1dc54b99c88a8dc74242ea3b7402bc472` |
| `tableRound.glb` | 6,444 | `f8daea9124a542a00b7bdacfddac82dc468573d43e44d7b54dd6316e9695754b` |
| `toaster.glb` | 14,924 | `38c1fb7b122be9997758c8ee855d87f28014cf282f24d66d39f4e8d8b236d2af` |

| `chairDesk.glb` | 39,016 | `46406619186034cbe92b19b79a5f1a8e3f442a17a70a7524ef2c0ad0f35095c6` |
| `computerScreen.glb` | 6,404 | `5942cbad29a2d2b956619569926e81d50a4174403d592fece6556e57632dc643` |
| `computerKeyboard.glb` | 3,476 | `9d9135789de2120e9f41ce3f0a56dd1b15f40adcc7888739bb842a2d820da322` |

`desk.glb` 是大厅迎宾台的桌子，2026-10-06 从同一个压缩包取出，同样没有修改二进制模型，运行时换成办公室的木色（见 `src/client/features/reception/world.ts`）。

`chair.glb` 和 `tableRound.glb` 是大厅骰子桌的四把椅子和圆桌（`src/client/features/dice/`），2026-10-06 取自同一个压缩包：包里其他文件的 SHA-256 和上表一致。

模型合计：238500 字节。`bookcaseClosedDoors.glb`（更衣室的衣柜）和 `coatRackStanding.glb`（更衣室的衣帽架）是 2026-10-06 从同一个下载地址取的，压缩包的 SHA-256 是 `e67652d0932cee41683f74711c03d3e192a2af9979ef8e6b237711f5482d46b0`，其中 `rugRound.glb` 与上表一致，说明是同一版素材包。摆放位置与失败行为见 [办公室装饰说明](../../../../docs/office-props.md)。

`chairDesk.glb`、`computerScreen.glb` 和 `computerKeyboard.glb` 于 2026-10-07 从上述同版 ZIP 取出，用于项目长桌东头的经理主位。
