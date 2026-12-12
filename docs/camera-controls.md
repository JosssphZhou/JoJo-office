# Camera controls

Back to the [README](../README.md).

The office starts in third person. Drag on the scene to orbit your character, and scroll to change the distance. Walls, furniture and ceilings shorten the camera distance when they obstruct the view. The camera follows your height while climbing between floors.

Open the menu with Tab, then choose Settings → You to switch between first and third person. Your viewing heading is retained even when your body faces a different direction on a seat. The vertical angle is retained within the third-person orbit's limits.

In first person, click the scene to capture the mouse. Esc releases it. Closing a window with its ✕ or Esc resumes mouse-look when the browser permits pointer capture. In third person the pointer remains free, and you can drag immediately after closing a window. Opening a window cancels any unfinished drag.

In fullscreen (the browser's, or the Mac client's View → 开关全屏), the pointer over the scene hides once the mouse has rested for 2 seconds and comes back as soon as you move it. It stays visible while a window, the menu, the emote wheel or the ping wheel is open, and outside fullscreen it never hides.

Full-screen projector playback also pauses your character. Close it with its ✕ or Esc to return to the office.

The overview at `/?overview` is a separate page mode. Open `/` to return to the normal camera and movement controls.

## 竖屏录制

窗口宽高比小于 1 时（桌面应用拖成竖长条，或者按手机比例打开的页面），镜头和界面换成竖屏的样子，拖动窗口时实时切换。宽高比大于等于 1 时，镜头参数和界面样式与原来完全相同。

镜头在 `src/client/player/portrait.ts`。从正方形到 9:16 逐渐过渡，9:16 及更窄时完全生效，所以窗口拖过正方形时镜头不会跳。

- 第三人称：镜头距离是你设的距离的 72%，最近 2.5 米；俯角加 0.16 弧度，最大 1.3；镜头对准你朝向的前方 0.8 米处，你面前的人在画面里有位置，不论他在你和镜头之间还是在你前面。墙壁和天花板照样把镜头往回推，你自己设的距离和俯角不变。
- 视野：第一人称左右保持 55 度，和正方形窗口一样；第三人称左右至少 45 度。两者都靠加大上下视野来补，第一人称的眼睛高度和抬头低头角度不变，手的画面跟着放大，仍在画面两个下角。俯视页、望远镜和凑近玩游戏时用它们自己的视野。

界面：楼层牌和按钮缩在顶部一行，按钮只留图标；「等你」横幅紧贴在下面，提示消息出在横幅下面；底部提示条居中，聊天收成左下角的圆形按钮，按 T 或点它展开；成员等侧栏挂在顶部右侧，横幅在时挂在横幅下面。员工卡片和终端窗口占满窗口。终端改用 Sarasa Term SC 一种字体（英文正好半个中文宽，中文填满两格，14 号字在 540 宽的窗口里看得到 70 列），按最近 12 行实际用到的列宽定字号（14 到 24 号，至少按 40 列算），字号变小立刻换、变大要稳定 2 秒；放不下的行右边盖一条渐变，仍可左右滚动。用 ⌘= 和 ⌘- 调过字号后按调的字号画，不再收窄。横屏时手动拖动或改过大小的终端窗口，在竖屏里不套用那个位置，也不能拖动，回到横屏后回到原来的位置。

桌面应用的窗口最小宽度是 360 像素，退出再打开保留竖长条的尺寸，见[桌面应用](desktop.md)。
