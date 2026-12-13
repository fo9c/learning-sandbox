from pathlib import Path

import qrcode
from PIL import Image, ImageDraw, ImageFont


ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "public" / "assets"
FONT_REGULAR = r"C:\Windows\Fonts\msyh.ttc"
FONT_BOLD = r"C:\Windows\Fonts\msyhbd.ttc"

INK = "#171D25"
ORANGE = "#C84E16"
ORANGE_LIGHT = "#E96B2C"
PAPER = "#F4F1EC"
MUTED = "#6E747C"
WHITE = "#FFFFFF"


def font(size, bold=False):
    return ImageFont.truetype(FONT_BOLD if bold else FONT_REGULAR, size)


def cover(image, size, focal_y=0.5):
    source = image.convert("RGB")
    target_w, target_h = size
    scale = max(target_w / source.width, target_h / source.height)
    resized = source.resize((round(source.width * scale), round(source.height * scale)), Image.Resampling.LANCZOS)
    left = max(0, (resized.width - target_w) // 2)
    top = max(0, round((resized.height - target_h) * focal_y))
    return resized.crop((left, top, left + target_w, top + target_h))


def wrap(draw, text, text_font, max_width):
    lines = []
    current = ""
    for char in text:
        candidate = current + char
        if draw.textlength(candidate, font=text_font) <= max_width:
            current = candidate
        else:
            if current:
                lines.append(current)
            current = char
    if current:
        lines.append(current)
    return "\n".join(lines)


def draw_wrapped(draw, xy, text, text_font, fill, max_width, spacing=14):
    wrapped = wrap(draw, text, text_font, max_width)
    draw.multiline_text(xy, wrapped, font=text_font, fill=fill, spacing=spacing)
    return draw.multiline_textbbox(xy, wrapped, font=text_font, spacing=spacing)


def poster_one():
    canvas = Image.new("RGB", (1200, 1500), PAPER)
    photo = cover(Image.open(ASSETS / "academy-hero.png"), (1200, 760), 0.42)
    canvas.paste(photo, (0, 0))
    overlay = Image.new("RGBA", photo.size, (0, 0, 0, 0))
    od = ImageDraw.Draw(overlay)
    for y in range(760):
        alpha = int(28 + 170 * (y / 759) ** 2)
        od.line((0, y, 1200, y), fill=(16, 22, 30, alpha))
    canvas.paste(overlay, (0, 0), overlay)
    draw = ImageDraw.Draw(canvas)
    draw.text((82, 74), "立誉商学院 线下实战课", font=font(28, True), fill=WHITE)
    draw.text((82, 470), "科学分钱\n实战营", font=font(96, True), fill=WHITE, spacing=8)
    draw.text((82, 690), "把利润目标、岗位责任和团队激励放进同一套经营机制", font=font(29), fill=WHITE)

    draw.rectangle((0, 760, 1200, 1500), fill=WHITE)
    draw.text((82, 844), "4天3夜沉浸式共创", font=font(54, True), fill=INK)
    draw_wrapped(draw, (82, 930), "不讲空泛概念，直接使用企业真实经营问题完成方案推演。课程结束时形成一份可执行的90天行动计划。", font(29), MUTED, 1036, 18)
    draw.line((82, 1112, 1118, 1112), fill="#DDD5CC", width=2)
    items = [("开课时间", "2026-09-04 至 09-07"), ("开课地点", "杭州滨江 立誉培训中心"), ("适合人群", "企业老板、业务负责人、人力资源负责人")]
    y = 1162
    for label, value in items:
        draw.text((82, y), label, font=font(24, True), fill=ORANGE)
        draw.text((285, y - 2), value, font=font(27, True), fill=INK)
        y += 92
    draw.rectangle((82, 1400, 1118, 1406), fill=ORANGE)
    canvas.save(ASSETS / "profit-camp-poster-01.png", quality=94)


def poster_two():
    canvas = Image.new("RGB", (1200, 1600), WHITE)
    draw = ImageDraw.Draw(canvas)
    draw.rectangle((0, 0, 1200, 18), fill=ORANGE)
    draw.text((82, 92), "从利润目标到团队行动", font=font(60, True), fill=INK)
    draw_wrapped(draw, (82, 184), "围绕经营目标拆解四个关键模块，让分钱规则能够被理解、被执行、被复盘。", font(28), MUTED, 880, 16)

    modules = [
        ("01", "利润池测算", "统一收入、成本与可分配利润的计算口径"),
        ("02", "岗位价值地图", "识别关键岗位、核心产出与协作边界"),
        ("03", "激励机制草案", "把奖励条件、责任人与检查节点写清楚"),
        ("04", "90天行动计划", "形成上线节奏、复盘机制与调整依据"),
    ]
    y = 340
    for number, title, body in modules:
        draw.text((82, y), number, font=font(42, True), fill=ORANGE_LIGHT)
        draw.text((190, y + 2), title, font=font(36, True), fill=INK)
        draw.text((190, y + 62), body, font=font(24), fill=MUTED)
        draw.line((82, y + 132, 1118, y + 132), fill="#E3DDD6", width=2)
        y += 178

    photo = cover(Image.open(ASSETS / "course-ecommerce.png"), (1036, 520), 0.5)
    canvas.paste(photo, (82, 1060))
    canvas.save(ASSETS / "profit-camp-poster-02.png", quality=94)


def poster_three():
    canvas = Image.new("RGB", (1200, 1420), PAPER)
    draw = ImageDraw.Draw(canvas)
    portrait = cover(Image.open(ASSETS / "instructor-yunhe.png"), (455, 620), 0.18)
    canvas.paste(portrait, (82, 90))
    draw.text((600, 102), "主讲老师", font=font(25, True), fill=ORANGE)
    draw.text((600, 158), "陈晨老师", font=font(56, True), fill=INK)
    draw_wrapped(draw, (600, 250), "阿里巴巴大政委HRG十年经验，长期服务电商企业的组织与人才管理。课程重点是帮助学员完成本企业的方案推演。", font(26), MUTED, 500, 18)

    draw.rectangle((0, 790, 1200, 1420), fill=INK)
    draw.text((82, 870), "你将带走", font=font(56, True), fill=WHITE)
    takeaways = ["一套利润池测算表", "一份岗位价值地图", "一套激励机制草案", "一份90天行动计划"]
    y = 982
    for index, item in enumerate(takeaways, start=1):
        draw.text((82, y), f"{index:02d}", font=font(25, True), fill=ORANGE_LIGHT)
        draw.text((166, y - 4), item, font=font(31, True), fill=WHITE)
        y += 74
    draw.line((82, 1282, 1118, 1282), fill="#4B5158", width=2)
    draw.text((82, 1320), "限额线下班  资料与价格均为演示数据", font=font(24), fill="#C9CDD1")
    canvas.save(ASSETS / "profit-camp-poster-03.png", quality=94)


def service_qr():
    qr = qrcode.QRCode(version=6, error_correction=qrcode.constants.ERROR_CORRECT_H, box_size=12, border=4)
    qr.add_data("https://liyu1688.cn/")
    qr.make(fit=True)
    image = qr.make_image(fill_color=INK, back_color=WHITE).convert("RGB")
    image = image.resize((720, 720), Image.Resampling.NEAREST)
    image.save(ASSETS / "wechat-service-qr-demo.png", quality=100)


if __name__ == "__main__":
    poster_one()
    poster_two()
    poster_three()
    service_qr()
    print("Generated course posters and service QR in", ASSETS)
