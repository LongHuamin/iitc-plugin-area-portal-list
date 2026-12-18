# area-portal-list

IITC 插件：用 Draw Tools 圈选区域后，统计并列出圈内的 portal。

## 需要

- [IITC-CE](https://iitc.app/)（桌面油猴脚本或 IITC Mobile）
- **Draw Tools** 插件
- （可选）**Keys** 或 **Live Inventory**，用于显示你持有的钥匙数

## 安装

桌面端 Tampermonkey、Violentmonkey 与 IITC Mobile 使用同一地址安装：

https://raw.githubusercontent.com/LongHuamin/iitc-plugin-area-portal-list/main/iitc-plugin-area-portal-list.user.js

1. 桌面端：在 Tampermonkey 或 Violentmonkey 中打开上面的地址，按提示安装。
2. IITC Mobile：用同一地址导入用户脚本。
3. 刷新 Intel 地图。之后的更新会从该地址自动获取。

## 用法

1. 用 Draw Tools 画多边形、圆形或矩形（可画多块，结果合并）。
2. 在 IITC 工具箱点击 **Area Portal List**（手机端在对应面板）。
3. 插件会统计圈内 portal，并请求圈内瓦片以补全当前地图上未显示的 portal（不会把它们画到地图上）。
4. 列表显示阵营、等级、Visited / Captured / Scout Controlled、钥匙等；点击名称会跳转到该 portal 并选中。
5. 点 **导出 CSV** 可保存当前列表。

窗口不会在启动时自动弹出。

## 构建

```bash
node build.js
node test/test-logic.js
```

## 版本

1.0.10
