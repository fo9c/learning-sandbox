from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageFilter


ROOT = Path(__file__).resolve().parents[1]
SHOTS = ROOT / "screenshots"
QA = ROOT / "qa"
DOC = ROOT / "doc-boards"

SOURCE_MAIN = ROOT.parent / "reference" / "liyu-main-home.png"

FONT_BOLD = Path(r"C:\Windows\Fonts\msyhbd.ttc")
FONT_REGULAR = Path(r"C:\Windows\Fonts\msyh.ttc")
BG = "#F6F3EE"
INK = "#17202B"
MUTED = "#68717D"
ORANGE = "#C84E16"


def font(size: int, bold: bool = False):
    target = FONT_BOLD if bold and FONT_BOLD.exists() else FONT_REGULAR
    return ImageFont.truetype(str(target), size=size)


def fit_image(path: Path, box: tuple[int, int], crop: bool = False) -> Image.Image:
    image = Image.open(path).convert("RGB")
    if crop:
        ratio = max(box[0] / image.width, box[1] / image.height)
        resized = image.resize((round(image.width * ratio), round(image.height * ratio)), Image.Resampling.LANCZOS)
        left = (resized.width - box[0]) // 2
        top = (resized.height - box[1]) // 2
        return resized.crop((left, top, left + box[0], top + box[1]))
    ratio = min(box[0] / image.width, box[1] / image.height)
    return image.resize((round(image.width * ratio), round(image.height * ratio)), Image.Resampling.LANCZOS)


def paste_card(canvas: Image.Image, path: Path, xy: tuple[int, int], box: tuple[int, int], label: str, crop: bool = False):
    x, y = xy
    draw = ImageDraw.Draw(canvas)
    shadow = Image.new("RGBA", (box[0] + 24, box[1] + 64), (0, 0, 0, 0))
    shadow_draw = ImageDraw.Draw(shadow)
    shadow_draw.rounded_rectangle((12, 10, box[0] + 12, box[1] + 52), 20, fill=(18, 28, 38, 38))
    shadow = shadow.filter(ImageFilter.GaussianBlur(12))
    canvas.paste(shadow, (x - 12, y - 10), shadow)
    draw.rounded_rectangle((x, y, x + box[0], y + box[1] + 44), 18, fill="#FFFFFF", outline="#E7E0D7", width=2)
    image = fit_image(path, box, crop=crop)
    image_x = x + (box[0] - image.width) // 2
    image_y = y + (box[1] - image.height) // 2
    canvas.paste(image, (image_x, image_y))
    draw.rectangle((x, y + box[1], x + box[0], y + box[1] + 44), fill="#FFFFFF")
    draw.text((x + 16, y + box[1] + 8), label, fill=INK, font=font(20, True))


def make_board(title: str, subtitle: str, cards: list[dict], size=(1800, 1000)) -> Image.Image:
    canvas = Image.new("RGB", size, BG)
    draw = ImageDraw.Draw(canvas)
    draw.rounded_rectangle((54, 42, 70, 120), 8, fill=ORANGE)
    draw.text((94, 44), title, fill=INK, font=font(40, True))
    draw.text((94, 98), subtitle, fill=MUTED, font=font(22))
    for item in cards:
        paste_card(canvas, **item)
    return canvas


def save_board(path: Path, title: str, subtitle: str, cards: list[dict], size=(1800, 1000)):
    path.parent.mkdir(parents=True, exist_ok=True)
    make_board(title, subtitle, cards, size=size).save(path, quality=94)


def main():
    save_board(
        QA / "01-brand-comparison.png",
        "视觉一致性对照",
        "左：客户主站色彩与商务气质  右：学院站首页延续方案",
        [
            {"path": SOURCE_MAIN, "xy": (70, 170), "box": (800, 650), "label": "客户主站参考", "crop": True},
            {"path": SHOTS / "home-desktop.png", "xy": (930, 170), "box": (800, 650), "label": "学院站实现", "crop": True},
        ],
        size=(1800, 900),
    )
    save_board(
        QA / "02-course-functional-comparison.png",
        "纯网页课程转化路径",
        "课程发现、详情说服与报名确认均采用电脑网站结构",
        [
            {"path": SHOTS / "courses-desktop.png", "xy": (70, 190), "box": (520, 361), "label": "课程中心网页"},
            {"path": SHOTS / "course-detail-desktop.png", "xy": (640, 190), "box": (520, 361), "label": "课程详情网页"},
            {"path": SHOTS / "enroll-desktop.png", "xy": (1210, 190), "box": (520, 361), "label": "报名确认网页"},
        ],
        size=(1800, 660),
    )
    save_board(
        QA / "03-learning-progress-comparison.png",
        "纯网页学员服务路径",
        "手机号登录、已购课程与课次进度统一在桌面网页门户中呈现",
        [
            {"path": SHOTS / "login-desktop.png", "xy": (70, 190), "box": (520, 361), "label": "手机号登录网页"},
            {"path": SHOTS / "student-center-desktop.png", "xy": (640, 190), "box": (520, 361), "label": "学习中心网页"},
            {"path": SHOTS / "student-progress-desktop.png", "xy": (1210, 190), "box": (520, 361), "label": "课程进度网页"},
        ],
        size=(1800, 660),
    )
    save_board(
        QA / "04-admin-extension.png",
        "后台管理扩展",
        "在学员端基础上补充班次、报名、出勤与进度的可运营管理页面",
        [
            {"path": SHOTS / "admin-dashboard-desktop.png", "xy": (70, 170), "box": (800, 650), "label": "经营概览", "crop": True},
            {"path": SHOTS / "admin-attendance-saved-desktop.png", "xy": (930, 170), "box": (800, 650), "label": "出勤与进度", "crop": True},
        ],
        size=(1800, 900),
    )

    save_board(
        DOC / "01-marketing-and-course.png",
        "营销入口与课程浏览",
        "主站导航接入、学院首页、课程搜索筛选；全部为电脑网页",
        [
            {"path": SHOTS / "home-desktop.png", "xy": (70, 190), "box": (800, 556), "label": "学院首页网页"},
            {"path": SHOTS / "courses-desktop.png", "xy": (930, 190), "box": (800, 556), "label": "课程中心网页"},
        ],
        size=(1800, 820),
    )
    save_board(
        DOC / "02-detail-and-enroll.png",
        "课程详情与报名",
        "内容介绍、价格班次、收藏、报名人选择与订单确认",
        [
            {"path": SHOTS / "course-detail-desktop.png", "xy": (70, 190), "box": (520, 361), "label": "课程详情网页"},
            {"path": SHOTS / "enroll-desktop.png", "xy": (640, 190), "box": (520, 361), "label": "确认报名网页"},
            {"path": SHOTS / "enroll-participant-modal-desktop.png", "xy": (1210, 190), "box": (520, 361), "label": "选择上课人弹窗"},
        ],
        size=(1800, 660),
    )
    save_board(
        DOC / "03-login-and-learning.png",
        "登录与学习中心",
        "手机号账户登录、课程状态分类、待上课提醒",
        [
            {"path": SHOTS / "login-desktop.png", "xy": (70, 190), "box": (800, 556), "label": "手机号登录网页"},
            {"path": SHOTS / "student-center-desktop.png", "xy": (930, 190), "box": (800, 556), "label": "学习中心网页"},
        ],
        size=(1800, 820),
    )
    save_board(
        DOC / "04-progress-and-profile.png",
        "课次进度与个人服务",
        "出勤记录、整体进度、个人中心与报名订单",
        [
            {"path": SHOTS / "student-progress-desktop.png", "xy": (70, 190), "box": (520, 361), "label": "课程进度网页"},
            {"path": SHOTS / "profile-desktop.png", "xy": (640, 190), "box": (520, 361), "label": "个人中心网页"},
            {"path": SHOTS / "orders-desktop.png", "xy": (1210, 190), "box": (520, 361), "label": "报名记录网页"},
        ],
        size=(1800, 660),
    )
    save_board(
        DOC / "05-consulting.png",
        "顾问咨询营销页",
        "独立服务入口、价值说明与预约初次沟通",
        [
            {"path": SHOTS / "consulting-desktop.png", "xy": (190, 160), "box": (1420, 700), "label": "顾问咨询网页", "crop": True},
        ],
        size=(1800, 940),
    )
    save_board(
        DOC / "06-admin-overview.png",
        "教务后台：经营与课程",
        "经营数据、今日课程、班次容量、课程维护",
        [
            {"path": SHOTS / "admin-dashboard-desktop.png", "xy": (70, 170), "box": (800, 650), "label": "经营概览", "crop": True},
            {"path": SHOTS / "admin-courses-desktop.png", "xy": (930, 170), "box": (800, 650), "label": "课程与班次", "crop": True},
        ],
        size=(1800, 900),
    )
    save_board(
        DOC / "07-admin-students-attendance.png",
        "教务后台：学员与进度",
        "报名关系、学员状态、批量出勤与自动进度计算",
        [
            {"path": SHOTS / "admin-students-desktop.png", "xy": (70, 170), "box": (800, 650), "label": "学员与报名", "crop": True},
            {"path": SHOTS / "admin-attendance-saved-desktop.png", "xy": (930, 170), "box": (800, 650), "label": "出勤与进度", "crop": True},
        ],
        size=(1800, 900),
    )


if __name__ == "__main__":
    main()
