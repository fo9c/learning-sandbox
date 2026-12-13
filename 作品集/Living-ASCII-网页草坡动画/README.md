# 风过山脊 · Living ASCII

从逆光勾出的细线，到谷底铺开的光，四幅草坡风景沿着风向展开。放大看，每一根草叶都由不同角度、不同颜色的笔画组成。

[透明版接入](project/TRANSPARENT.md) · [透明预览页源码](project/transparent.html) · [黑底版接入](project/README.md) · [返回作品集](../)

## 动态透明版

天空透出页面背景，草坡保留原来的颜色和暗部层次。草尖随风越过山脊，摆回时露出下方内容。四幕共用同一个播放器。点击下图查看第三幕的透明首帧。

[![透明背景上的两道绿色山脊，边缘有向上伸展的草尖](project/images/ridges-alpha.png)](project/images/ridges-alpha.png)

[01 逆光草坡](project/images/hills-alpha.png) · [02 风吹草谷](project/images/valley-alpha.png) · [03 层叠山脊](project/images/ridges-alpha.png) · [04 深谷微光](project/images/basin-alpha.png)

在本地打开[透明版示例](project/TRANSPARENT.md#3-在实际网页验收)，可切换白底、深色、棋盘格、叠层或自选色，拖动进度条并导出透明 PNG。原图没有透明通道，边缘草尖由程序根据坡形、邻近草色和风场重建。

## 黑底原版

### 01 逆光草坡 · Backlit Hills

[![明亮的草尖在近乎全黑的背景上勾出两道起伏的山脊](hills.png)](hills.png)

### 02 风吹草谷 · Wind Valley

[![草叶泛着黄绿色的光，细密的亮纹沿着谷地起伏](valley.png)](valley.png)

### 03 层叠山脊 · Layered Ridges

[![两道山脊从左右两侧伸向谷底，向阳坡面交织着黄绿色的斜纹](ridges.png)](ridges.png)

### 04 深谷微光 · Basin Glow

[![微光沿着陡峭的山坡向下延伸，在深色谷底交汇](basin.png)](basin.png)

## 观看

静帧均可点击查看原尺寸。[透明版](project/TRANSPARENT.md)和[黑底原版](project/README.md)均支持四幕切换，每幕循环 16 秒。仓库未部署在线演示。

## 给网页 Agent

> 请按[透明版接入说明](project/TRANSPARENT.md)替换现有四幕草坡，保留页面布局和控件。移除草坡旧的山形裁剪、遮罩及黑底，使用一个 `<living-ascii-alpha>` 切换场景。在浅色背景与深色卡片上验证第三幕草尖随风伸出和收回。

## 制作

基于 [Yusen 的 Living ASCII](https://github.com/yusen-dev/living-ascii/tree/510bd644e88d37a40a0143e8c926ad989f60da32) 制作。四幕分别使用预先计算的草叶方向贴图，减弱暗部反光，通过 WebGL 2 实时绘制。

黑底版已在本地 Chrome 核对四幕全部 1,536 帧的字形、方向和颜色数据。透明版另行逐帧检查了天空透明度、坡内遮挡、两侧草尖运动和循环衔接，验证了透明静帧回退。未验证外部网站的实际部署。
