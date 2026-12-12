# 风过山脊 · Living ASCII

从逆光勾出的细线，到谷底铺开的光，四幅草坡风景沿着风向展开。放大看，每一根草叶都由不同角度、不同颜色的笔画组成。

[播放与网页接入](project/README.md) · [示例页面源码](project/index.html) · [返回作品集](../)

## 01 逆光草坡 · Backlit Hills

[![明亮的草尖在近乎全黑的背景上勾出两道起伏的山脊](hills.png)](hills.png)

## 02 风吹草谷 · Wind Valley

[![草叶泛着黄绿色的光，细密的亮纹沿着谷地起伏](valley.png)](valley.png)

## 03 层叠山脊 · Layered Ridges

[![两道山脊从左右两侧伸向谷底，向阳坡面交织着黄绿色的斜纹](ridges.png)](ridges.png)

## 04 深谷微光 · Basin Glow

[![微光沿着陡峭的山坡向下延伸，在深色谷底交汇](basin.png)](basin.png)

## 观看

上图是每幕的第一帧，点击可看原尺寸。按[播放说明](project/README.md)在本地运行示例，使用画面下方的四个选项切换场景。每幕循环 16 秒。仓库未部署在线演示。

## 给网页 Agent

> 请按[接入说明](project/README.md)下载播放器和四套素材，接入现有网页的 01–04 四个场景。复用一个组件，只切换 scene 属性。保留现有网页布局、按钮和默认选项。直接使用原版着色和笔画，逐幕核对画面与网格尺寸。

## 制作

基于 [Yusen 的 Living ASCII](https://github.com/yusen-dev/living-ascii/tree/510bd644e88d37a40a0143e8c926ad989f60da32) 制作。四幕分别使用预先计算的草叶方向贴图，减弱暗部反光，通过 WebGL 2 实时绘制。

本地 Chrome 逐帧核对了四幕共 1,536 帧的字形、方向与颜色数据，结果与原始导出一致。
