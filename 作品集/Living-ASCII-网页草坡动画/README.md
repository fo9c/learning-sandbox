# 风过山脊 · Living ASCII

四幕草坡由细小的字符组成。风过山脊时，笔画在原来的网格里改变方向，笔画之间的天空透出网页背景。坡内保留原有的颜色和暗纹，山脊边缘没有补画草丝。

[网页接入说明](project/TRANSPARENT.md) · [本地预览方法](project/README.md) · [返回作品集](../)

## 四幕透明首帧

点击图片可看原尺寸。网站上四幕共用一个播放器，只需切换场景。

| 01 逆光草坡 · Backlit Hills | 02 风吹草谷 · Wind Valley |
| --- | --- |
| [![逆光照亮坡顶的细密字符](project/images/hills-alpha.png)](project/images/hills-alpha.png) | [![两侧草坡向山谷中间收拢](project/images/valley-alpha.png)](project/images/valley-alpha.png) |
| **03 层叠山脊 · Layered Ridges** | **04 深谷微光 · Basin Glow** |
| [![左右两道山脊交叠，字符延伸到透明天空](project/images/ridges-alpha.png)](project/images/ridges-alpha.png) | [![微光沿两侧陡坡滑入深谷](project/images/basin-alpha.png)](project/images/basin-alpha.png) |

## 制作与验证

基于 [Yusen 的 Living ASCII](https://github.com/yusen-dev/living-ascii/tree/510bd644e88d37a40a0143e8c926ad989f60da32) 制作。WebGL 2 实时绘制，每幕 16 秒，目标帧率 24 fps。天空透明度随原有字符运动更新。

本地 Chrome 逐帧核对了四幕共 1,536 帧。字符、方向和颜色数据与原始精细版一致，透明版保留的像素颜色未变。第二幕天空中的逆光亮纹随天空一起移除。外部网站的接入效果仍需在对应页面验收。
