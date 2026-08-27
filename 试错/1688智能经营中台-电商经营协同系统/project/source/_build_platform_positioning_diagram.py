from pathlib import Path

from PIL import Image, ImageDraw, ImageFont


ROOT = Path(r"C:\Users\fo9c\Documents\ChatGPT\实际工作")
OUTPUT = ROOT / "1688智能经营中台_平台总体定位与系统边界_精修版V3.png"

W, H = 1800, 1500
BG = "#F8F9FB"
INK = "#1F2A3D"
MUTED = "#667085"
NAVY = "#17365D"
NAVY_2 = "#244A77"
ORANGE = "#FF6A00"
ORANGE_SOFT = "#FFF1E6"
GREEN = "#1C9B68"
GREEN_SOFT = "#EAF7F1"
PURPLE = "#7467D8"
PURPLE_SOFT = "#F0EEFF"
BLUE = "#377CC8"
BLUE_SOFT = "#EAF3FC"
WHITE = "#FFFFFF"
LINE = "#D7DEE8"

FONT_REGULAR = r"C:\Windows\Fonts\msyh.ttc"
FONT_BOLD = r"C:\Windows\Fonts\msyhbd.ttc"


def font(size, bold=False):
    return ImageFont.truetype(FONT_BOLD if bold else FONT_REGULAR, size)


canvas = Image.new("RGB", (W, H), BG)
draw = ImageDraw.Draw(canvas)


def rounded_card(box, fill=WHITE, radius=28, border=None, border_width=2, shadow=True):
    x1, y1, x2, y2 = box
    if shadow:
        draw.rounded_rectangle((x1 + 5, y1 + 7, x2 + 5, y2 + 7), radius=radius, fill="#E9EDF2")
    draw.rounded_rectangle(box, radius=radius, fill=fill, outline=border, width=border_width)


def centered(text, cx, y, fnt, fill=INK):
    bbox = draw.textbbox((0, 0), text, font=fnt)
    draw.text((cx - (bbox[2] - bbox[0]) / 2, y), text, font=fnt, fill=fill)


def pill(text, box, fill, text_fill, outline=None):
    draw.rounded_rectangle(box, radius=20, fill=fill, outline=outline, width=1 if outline else 0)
    fnt = font(22, True)
    bbox = draw.textbbox((0, 0), text, font=fnt)
    x1, y1, x2, y2 = box
    draw.text(
        (x1 + (x2 - x1 - (bbox[2] - bbox[0])) / 2, y1 + (y2 - y1 - (bbox[3] - bbox[1])) / 2 - 2),
        text,
        font=fnt,
        fill=text_fill,
    )


def arrow(start, end, color=BLUE, width=5, head=14):
    x1, y1 = start
    x2, y2 = end
    draw.line((x1, y1, x2, y2), fill=color, width=width)
    if abs(x2 - x1) >= abs(y2 - y1):
        if x2 >= x1:
            points = [(x2, y2), (x2 - head, y2 - head * 0.65), (x2 - head, y2 + head * 0.65)]
        else:
            points = [(x2, y2), (x2 + head, y2 - head * 0.65), (x2 + head, y2 + head * 0.65)]
    else:
        if y2 >= y1:
            points = [(x2, y2), (x2 - head * 0.65, y2 - head), (x2 + head * 0.65, y2 - head)]
        else:
            points = [(x2, y2), (x2 - head * 0.65, y2 + head), (x2 + head * 0.65, y2 + head)]
    draw.polygon(points, fill=color)


def capability_card(box, number, title, subtitle, tags, accent, tint):
    x1, y1, x2, y2 = box
    rounded_card(box, fill=WHITE, radius=22, border=LINE, border_width=2, shadow=False)
    draw.rounded_rectangle((x1, y1, x2, y1 + 8), radius=4, fill=accent)
    pill(number, (x1 + 30, y1 + 34, x1 + 104, y1 + 76), tint, accent)
    draw.text((x1 + 30, y1 + 98), title, font=font(34, True), fill=INK)
    draw.text((x1 + 30, y1 + 151), subtitle, font=font(23), fill=MUTED)
    tag_widths = []
    for tag in tags:
        bbox = draw.textbbox((0, 0), tag, font=font(21, True))
        tag_widths.append((bbox[2] - bbox[0]) + 38)
    gap = 12
    cursor = x1 + 30
    for tag, width in zip(tags, tag_widths):
        if cursor + width > x2 - 28:
            break
        pill(tag, (cursor, y2 - 64, cursor + width, y2 - 24), tint, accent)
        cursor += width + gap


# Header
draw.rounded_rectangle((96, 70, 106, 112), radius=5, fill=ORANGE)
draw.text((126, 68), "平台总体定位", font=font(28, True), fill=NAVY)
draw.text((96, 132), "经营决策驱动的智能经营中台", font=font(58, True), fill=INK)
draw.text((96, 210), "一个核心账号 · 一个统一入口 · 多个 Agent 在后台协作", font=font(27), fill=MUTED)
draw.rounded_rectangle((96, 274, 1704, 280), radius=3, fill="#E1E6ED")
draw.rounded_rectangle((96, 274, 516, 280), radius=3, fill=ORANGE)

# Owner
rounded_card((350, 322, 1450, 448), fill=NAVY, radius=24, border=NAVY, shadow=False)
pill("决策中心", (390, 352, 560, 398), ORANGE, WHITE)
draw.text((600, 347), "核心用户（默认主账号）", font=font(38, True), fill=WHITE)
draw.text((600, 400), "提出目标 · 查看结果 · 确认关键事项", font=font(24), fill="#D9E5F3")

arrow((900, 448), (900, 492), color=ORANGE, width=6, head=17)

# Workbench
rounded_card((220, 500, 1580, 660), fill=WHITE, radius=24, border="#B9C9DB", border_width=2, shadow=False)
draw.rounded_rectangle((220, 500, 238, 660), radius=8, fill=ORANGE)
draw.text((280, 535), "个人经营工作台", font=font(40, True), fill=NAVY)
draw.text((280, 594), "经营摘要    任务进度    业务工作区    待确认事项", font=font(26), fill=MUTED)
pill("统一入口", (1336, 550, 1510, 610), BLUE_SOFT, BLUE)

# Internal branch
centered("系统内部能力", 900, 696, font(24, True), NAVY)
draw.line((900, 660, 900, 728), fill=BLUE, width=5)
draw.line((335, 728, 1465, 728), fill=BLUE, width=5)
for cx in (335, 900, 1465):
    arrow((cx, 728), (cx, 770), color=BLUE, width=5, head=13)

capability_card(
    (96, 776, 574, 1048),
    "01",
    "规则与数据引擎",
    "让结果可计算、可追溯",
    ["资料归档", "规则校验", "利润计算"],
    GREEN,
    GREEN_SOFT,
)
capability_card(
    (661, 776, 1139, 1048),
    "02",
    "Agent 协作层",
    "让复杂问题更容易理解",
    ["理解目标", "整理证据", "比较方案"],
    PURPLE,
    PURPLE_SOFT,
)
capability_card(
    (1226, 776, 1704, 1048),
    "03",
    "人工决策闸门",
    "关键经营动作不自动越权",
    ["定品", "定价", "上架", "预算"],
    ORANGE,
    ORANGE_SOFT,
)

# External sources
draw.text((96, 1094), "外部信息与现实执行", font=font(26, True), fill=NAVY)
rounded_card((96, 1142, 832, 1272), fill=BLUE_SOFT, radius=20, border="#CFE0F2", shadow=False)
pill("数据来源", (126, 1172, 278, 1218), BLUE_SOFT, BLUE)
draw.text((310, 1166), "业务系统", font=font(30, True), fill=INK)
draw.text((310, 1212), "1688、店铺、ERP、PIM及已授权接口", font=font(22), fill=MUTED)

rounded_card((968, 1142, 1704, 1272), fill=ORANGE_SOFT, radius=20, border="#F6D8BF", shadow=False)
pill("现实执行", (998, 1172, 1150, 1218), ORANGE_SOFT, ORANGE)
draw.text((1182, 1166), "业务人员", font=font(30, True), fill=INK)
draw.text((1182, 1212), "员工、供应商提供资料并执行确认结果", font=font(22), fill=MUTED)

arrow((335, 1142), (335, 1070), color=GREEN, width=5, head=13)
arrow((1465, 1142), (1465, 1070), color=ORANGE, width=5, head=13)

# Boundary statement
rounded_card((96, 1320, 1704, 1444), fill=WHITE, radius=22, border="#F2C49F", shadow=False)
draw.rounded_rectangle((96, 1320, 108, 1444), radius=6, fill=ORANGE)
pill("使用边界", (134, 1358, 310, 1406), ORANGE_SOFT, ORANGE)
draw.text((354, 1344), "系统先服务核心用户", font=font(29, True), fill=NAVY)
draw.text((354, 1390), "不替代现实人员 · 不建设复杂审批链 · 关键经营动作必须经过人工确认", font=font(23), fill=MUTED)

canvas.save(OUTPUT, format="PNG", optimize=True)
print(OUTPUT)
