# 咨询师模型

模型使用和国王相同的 0.34 米圆头比例，坐在大厅西墙窗边的扶手椅上。模型、头像和代码不含私人姓名或参考照片。

`buildCounselor()` 返回稳定的 `root`、`head`、`update(dt, mode, lookAt?)`，另有 `ready: Promise<boolean>` 供加载检查。`lookAt` 是世界坐标；模式为 `idle`、`talking`、`thinking`。空闲时呼吸并每 11 秒翻一次笔记本，接待时平滑转头，思考时低头。GLB 下载失败时 `ready` 返回 `false`，不产生未处理异常；调用方应保留关闭入口或显示资源错误，不把空椅子当作加载成功。

`placeCounselor(model.root)` 返回 `group`、`colliders`、`stand`。只在功能已开启、非访客且当前楼层为 `herdr-all` 时调用并挂载。切出大厅时同时移除场景和碰撞。位置、碰撞、站立点和来访者座位都来自 `src/shared/counselor-place.ts`：那里只写她的坐标、朝向和两把椅子的间距，家具摆在她自己的坐标系里，碰撞盒、站立点 `COUNSELOR_PLACE.stand`、对话时国王坐的 `COUNSELOR_SEAT` 都由它算出来。换位置只改那一处，不要在接线模块复制数值。

导航通过 `officeNav({ ...table, counselor: true })` 启用同一组家具障碍。其他楼层与关闭功能时不带该字段。站立点取 `COUNSELOR_PLACE.stand`，按 E 的交互点是两把椅子中间的 `COUNSELOR_PLACE.middle`，巡检列表取 `stopsFor(counselor)`；静态 `STOPS` 包含全部可选站立点。

功能开关、大厅安装、E 键对话与服务端在 `src/client/features/counselor/counselor.ts` 和 `src/server/counselor/`，见 [咨询师](咨询师.md)。导航楼层形状的 `counselor` 由 `src/client/core/worlds.ts` 的 `officeShape` 通过 `counselorShape`（`src/shared/counselor.ts`）设置，不能只挂模型。

重新生成模型与头像：

```sh
AO_SHOTS=/tmp/counselor-shots /Applications/Blender.app/Contents/MacOS/Blender \
  -b -t 2 --factory-startup --python-exit-code 1 \
  -P blender/scripts/build_counselor.py -- --shots
```

脚本生成 `src/client/models/counselor.glb` 和功能目录里的 `portrait.png`，审查图写入 `AO_SHOTS`。参考照片和对比图只能保存在仓库外。
