from pathlib import Path
from docx import Document
from docx.enum.section import WD_SECTION
from docx.enum.table import WD_CELL_VERTICAL_ALIGNMENT, WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_BREAK, WD_LINE_SPACING
from docx.enum.style import WD_STYLE_TYPE
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Inches, Pt, RGBColor


ROOT = Path(r"C:\Users\fo9c\Documents\ChatGPT\立誉-学院软件")
PROJECT = ROOT / "liyu-academy-demo"
OUTPUT = ROOT / "立誉商学院网站项目方案.docx"

ORANGE = "C84E16"
ORANGE_DARK = "A83B0F"
ORANGE_PALE = "FFF1E8"
INK = "17202B"
MUTED = "66717E"
WARM = "F6F3EE"
LINE = "E7E0D7"
GREEN = "2E7D5B"


def rgb(hex_value: str) -> RGBColor:
    return RGBColor.from_string(hex_value)


def set_cell_shading(cell, fill: str):
    tc_pr = cell._tc.get_or_add_tcPr()
    shd = tc_pr.find(qn("w:shd"))
    if shd is None:
        shd = OxmlElement("w:shd")
        tc_pr.append(shd)
    shd.set(qn("w:fill"), fill)


def set_cell_margins(cell, top=100, start=120, bottom=100, end=120):
    tc = cell._tc
    tc_pr = tc.get_or_add_tcPr()
    tc_mar = tc_pr.first_child_found_in("w:tcMar")
    if tc_mar is None:
        tc_mar = OxmlElement("w:tcMar")
        tc_pr.append(tc_mar)
    for key, value in (("top", top), ("start", start), ("bottom", bottom), ("end", end)):
        node = tc_mar.find(qn(f"w:{key}"))
        if node is None:
            node = OxmlElement(f"w:{key}")
            tc_mar.append(node)
        node.set(qn("w:w"), str(value))
        node.set(qn("w:type"), "dxa")


def set_repeat_table_header(row):
    tr_pr = row._tr.get_or_add_trPr()
    tbl_header = OxmlElement("w:tblHeader")
    tbl_header.set(qn("w:val"), "true")
    tr_pr.append(tbl_header)


def set_row_cant_split(row):
    tr_pr = row._tr.get_or_add_trPr()
    cant_split = OxmlElement("w:cantSplit")
    tr_pr.append(cant_split)


def add_page_number(paragraph):
    run = paragraph.add_run()
    fld_char_1 = OxmlElement("w:fldChar")
    fld_char_1.set(qn("w:fldCharType"), "begin")
    instr_text = OxmlElement("w:instrText")
    instr_text.set(qn("xml:space"), "preserve")
    instr_text.text = " PAGE "
    fld_char_2 = OxmlElement("w:fldChar")
    fld_char_2.set(qn("w:fldCharType"), "end")
    run._r.append(fld_char_1)
    run._r.append(instr_text)
    run._r.append(fld_char_2)


def set_repeat_header(row):
    set_repeat_table_header(row)


def set_run(run, size=None, bold=None, color=None, font_name="Microsoft YaHei"):
    run.font.name = font_name
    run._element.rPr.rFonts.set(qn("w:eastAsia"), font_name)
    if size:
        run.font.size = Pt(size)
    if bold is not None:
        run.bold = bold
    if color:
        run.font.color.rgb = rgb(color)


def style_paragraph(paragraph, before=0, after=6, line=1.25):
    fmt = paragraph.paragraph_format
    fmt.space_before = Pt(before)
    fmt.space_after = Pt(after)
    fmt.line_spacing = line


def add_kicker(doc, text):
    p = doc.add_paragraph()
    style_paragraph(p, before=2, after=4, line=1.0)
    p.paragraph_format.keep_with_next = False
    p.paragraph_format.space_after = Pt(8)
    p.paragraph_format.line_spacing = Pt(12)
    r = p.add_run(text)
    set_run(r, 9, True, ORANGE)
    r.font.letter_spacing = Pt(0.4)
    return p


def add_heading(doc, text, level=1):
    p = doc.add_paragraph(style=f"Heading {level}")
    r = p.add_run(text)
    set_run(r)
    return p


def add_section_title(doc, kicker, title):
    p = doc.add_paragraph(style="Heading 1")
    p.paragraph_format.space_before = Pt(6)
    p.paragraph_format.space_after = Pt(10)
    p.paragraph_format.keep_with_next = True
    number = kicker.strip().split()[0]
    first = p.add_run(number)
    set_run(first, 14, True, ORANGE)
    second = p.add_run(f"  {title}")
    set_run(second, 22, True, INK)
    return p


def add_body(doc, text, bold_lead=None):
    p = doc.add_paragraph()
    style_paragraph(p)
    if bold_lead and text.startswith(bold_lead):
        lead = p.add_run(bold_lead)
        set_run(lead, 10.5, True, INK)
        rest = p.add_run(text[len(bold_lead):])
        set_run(rest, 10.5, False, INK)
    else:
        r = p.add_run(text)
        set_run(r, 10.5, False, INK)
    return p


def add_bullet(doc, text, level=0):
    p = doc.add_paragraph(style="List Bullet" if level == 0 else "List Bullet 2")
    style_paragraph(p, after=3)
    set_run(p.add_run(text), 10.2, False, INK)
    return p


def add_callout(doc, title, text, color=ORANGE_PALE):
    table = doc.add_table(rows=1, cols=1)
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    table.autofit = False
    table.columns[0].width = Inches(6.75)
    cell = table.cell(0, 0)
    set_cell_shading(cell, color)
    set_cell_margins(cell, top=150, start=180, bottom=150, end=180)
    p = cell.paragraphs[0]
    style_paragraph(p, after=4)
    set_run(p.add_run(title), 11, True, ORANGE_DARK)
    p2 = cell.add_paragraph()
    style_paragraph(p2, after=0)
    set_run(p2.add_run(text), 10, False, INK)
    doc.add_paragraph().paragraph_format.space_after = Pt(0)
    return table


def add_board(doc, filename, caption):
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_before = Pt(6)
    p.paragraph_format.space_after = Pt(4)
    r = p.add_run()
    r.add_picture(str(PROJECT / "doc-boards" / filename), width=Inches(6.75))
    cap = doc.add_paragraph()
    cap.alignment = WD_ALIGN_PARAGRAPH.CENTER
    style_paragraph(cap, after=8, line=1.0)
    set_run(cap.add_run(caption), 8.5, False, MUTED)


def add_page_break(doc):
    doc.add_page_break()


def add_feature_table(doc):
    headers = ["模块", "主要页面", "用户动作", "一期建议"]
    rows = [
        ["营销获客", "学院首页、课程中心、课程详情、顾问咨询", "浏览、筛选、收藏、咨询", "必做"],
        ["报名转化", "确认报名、选择上课人、报名记录", "选择班次、登记人员、提交报名", "建议必做"],
        ["学员履约", "登录、学习中心、课程进度、个人中心", "查课程、看课次、看出勤、申请补课", "必做"],
        ["教务运营", "经营概览、课程与班次、学员与报名、出勤与进度", "建班、分配课程、录入出勤、更新进度", "必做"],
        ["后续扩展", "二维码签到、短信提醒、支付发票、数据对接", "自助签到、消息触达、在线交易", "分阶段评估"],
    ]
    table = doc.add_table(rows=1, cols=len(headers))
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    table.style = "Table Grid"
    widths = [1.05, 2.15, 2.15, 1.0]
    for i, header in enumerate(headers):
        cell = table.rows[0].cells[i]
        cell.width = Inches(widths[i])
        set_cell_shading(cell, INK)
        set_cell_margins(cell)
        p = cell.paragraphs[0]
        p.alignment = WD_ALIGN_PARAGRAPH.LEFT
        style_paragraph(p, after=0)
        set_run(p.add_run(header), 9.2, True, "FFFFFF")
    set_repeat_header(table.rows[0])
    set_row_cant_split(table.rows[0])
    for index, row in enumerate(rows):
        cells = table.add_row().cells
        set_row_cant_split(table.rows[-1])
        for i, value in enumerate(row):
            cells[i].width = Inches(widths[i])
            cells[i].vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.CENTER
            set_cell_margins(cells[i])
            if index % 2 == 1:
                set_cell_shading(cells[i], "FBF9F6")
            p = cells[i].paragraphs[0]
            style_paragraph(p, after=0, line=1.15)
            set_run(p.add_run(value), 8.8, i == 0, INK)
    return table


def add_progress_table(doc):
    headers = ["方案", "具体做法", "优点", "注意点", "适用阶段"]
    rows = [
        ["A 后台批量录入", "教务在每次线下课后勾选已到、请假、缺席，保存后自动重算课次进度。", "准确、可追溯、成本最低", "依赖教务操作", "一期推荐"],
        ["B 二维码签到", "每个班次或课次生成动态二维码，学员登录后扫码签到。", "现场效率高、即时更新", "需防代签、处理迟到与补签", "二期可选"],
        ["C 学员自助确认", "学员在课程页点击到课，教务二次审核。", "开发较轻、学员参与感强", "真实性较弱、需审核", "小班试用"],
        ["D 外部系统同步", "若现有CRM或报名系统有稳定API，由系统自动同步报名、班次和出勤。", "减少重复录入", "先确认接口权限与数据质量", "有接口后评估"],
    ]
    table = doc.add_table(rows=1, cols=5)
    table.style = "Table Grid"
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    widths = [1.0, 2.25, 1.3, 1.45, 0.85]
    for i, header in enumerate(headers):
        cell = table.rows[0].cells[i]
        cell.width = Inches(widths[i])
        set_cell_shading(cell, ORANGE_DARK)
        set_cell_margins(cell, 90, 80, 90, 80)
        p = cell.paragraphs[0]
        style_paragraph(p, after=0)
        set_run(p.add_run(header), 8.5, True, "FFFFFF")
    set_repeat_header(table.rows[0])
    set_row_cant_split(table.rows[0])
    for ridx, row in enumerate(rows):
        cells = table.add_row().cells
        set_row_cant_split(table.rows[-1])
        for i, value in enumerate(row):
            cells[i].width = Inches(widths[i])
            cells[i].vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.TOP
            set_cell_margins(cells[i], 90, 80, 90, 80)
            if ridx == 0:
                set_cell_shading(cells[i], ORANGE_PALE)
            p = cells[i].paragraphs[0]
            style_paragraph(p, after=0, line=1.1)
            set_run(p.add_run(value), 8.2, i == 0, INK)
    return table


def setup_document() -> Document:
    doc = Document()
    doc.settings.odd_and_even_pages_header_footer = False
    section = doc.sections[0]
    section.page_width = Inches(8.5)
    section.page_height = Inches(11)
    section.top_margin = Inches(0.65)
    section.bottom_margin = Inches(0.62)
    section.left_margin = Inches(0.78)
    section.right_margin = Inches(0.78)

    normal = doc.styles["Normal"]
    normal.font.name = "Microsoft YaHei"
    normal._element.rPr.rFonts.set(qn("w:eastAsia"), "Microsoft YaHei")
    normal.font.size = Pt(10.5)
    normal.font.color.rgb = rgb(INK)
    normal.paragraph_format.space_after = Pt(6)
    normal.paragraph_format.line_spacing = 1.25

    for level, size, color, before, after in (
        (1, 22, INK, 10, 8),
        (2, 16, INK, 10, 5),
        (3, 12, ORANGE_DARK, 8, 4),
    ):
        style = doc.styles[f"Heading {level}"]
        style.font.name = "Microsoft YaHei"
        style._element.rPr.rFonts.set(qn("w:eastAsia"), "Microsoft YaHei")
        style.font.size = Pt(size)
        style.font.bold = True
        style.font.color.rgb = rgb(color)
        style.paragraph_format.space_before = Pt(before)
        style.paragraph_format.space_after = Pt(after)
        style.paragraph_format.keep_with_next = True

    for name in ("List Bullet", "List Bullet 2"):
        style = doc.styles[name]
        style.font.name = "Microsoft YaHei"
        style._element.rPr.rFonts.set(qn("w:eastAsia"), "Microsoft YaHei")

    header = section.header
    hp = header.paragraphs[0]
    hp.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    set_run(hp.add_run("立誉商学院网站项目方案  ·  方案演示版"), 8, False, MUTED)
    footer = section.footer
    fp = footer.paragraphs[0]
    fp.alignment = WD_ALIGN_PARAGRAPH.CENTER
    set_run(fp.add_run("立誉商学院  |  "), 8, False, MUTED)
    add_page_number(fp)

    doc.core_properties.title = "立誉商学院网站项目方案"
    doc.core_properties.subject = "以页面和功能为主导的静态演示方案"
    doc.core_properties.author = "项目方案演示"
    return doc


def build():
    doc = setup_document()

    # Cover
    p = doc.add_paragraph()
    style_paragraph(p, before=28, after=8, line=1.0)
    set_run(p.add_run("立誉 · 商学院"), 11, True, ORANGE)
    p = doc.add_paragraph()
    style_paragraph(p, after=6, line=1.0)
    set_run(p.add_run("网站项目方案"), 30, True, INK)
    p = doc.add_paragraph()
    style_paragraph(p, after=16)
    set_run(p.add_run("纯 Web 网站：营销获客、课程报名、学员履约与教务管理"), 13, False, MUTED)
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    r = p.add_run()
    r.add_picture(str(PROJECT / "public" / "assets" / "academy-hero.png"), width=Inches(6.8), height=Inches(3.75))
    p = doc.add_paragraph()
    style_paragraph(p, before=10, after=8, line=1.35)
    set_run(p.add_run("本方案以立誉主站的橙色商务气质为视觉基准，交付形态全部为电脑网站页面：公开课程站、学员门户和教务后台。竞品小程序仅用于理解业务功能，不采用其手机导航、底部Tab或小程序页面结构。"), 11, False, INK)
    p = doc.add_paragraph()
    style_paragraph(p, before=14, after=2)
    set_run(p.add_run("方案日期  2026年8月26日"), 9, False, MUTED)
    p = doc.add_paragraph()
    style_paragraph(p, after=2)
    set_run(p.add_run("版本说明  纯Web静态原型与演示数据，不开发小程序，不连接真实支付或用户系统"), 9, False, MUTED)

    add_page_break(doc)
    add_section_title(doc, "01  项目理解", "一句话需求概括")
    add_callout(
        doc,
        "核心需求",
        "为立誉新增一个独立的纯Web商学院网站，并在主站导航增加“AI工具”和“商学院”两个入口；学院站既面向潜在客户展示和报名课程，也面向已购学员提供手机号登录、课程详情、课次进度、出勤和补课记录，同时提供电脑端教务后台管理课程、班次、报名、学员与进度。",
    )
    add_heading(doc, "建议定位：不是单纯查看页，而是完整业务闭环", 2)
    add_body(doc, "公开端负责“让客户看懂并愿意报名”，学员端负责“让已购学员知道上什么、上到哪、下一步做什么”，后台负责“让教务能把线下培训过程录入并形成可信进度”。")
    add_bullet(doc, "主站导航：新增“AI工具”链接至 ai.liyu1688.cn，新增“商学院”链接至独立学院站。")
    add_bullet(doc, "公开营销：课程列表、城市与主题筛选、课程详情、讲师、学员评价、剩余名额、顾问咨询。")
    add_bullet(doc, "报名转化：选择班次和上课人、填写备注、提交报名、查看报名记录。")
    add_bullet(doc, "学员履约：手机号账户登录、课程状态、课次清单、出勤、补课与整体进度。")
    add_bullet(doc, "教务运营：课程和班次、学员报名关系、批量出勤、进度更新与待办事项。")

    add_page_break(doc)
    add_heading(doc, "一期范围总览", 2)
    add_feature_table(doc)

    add_page_break(doc)
    add_section_title(doc, "02  卖课平台网页调研", "纯Web页面应该怎样组织")
    add_heading(doc, "小鹅通 PC 版知识店铺", 2)
    add_bullet(doc, "官方将PC版定位为“品牌官网 + 网校”，强调真正的宽屏页面、独立域名、课程展示和沉浸式学习。")
    add_bullet(doc, "可借鉴：独立学院首页、课程分类与搜索、完整课程详情和登录后的学习中心。")
    add_heading(doc, "有赞教育", 2)
    add_bullet(doc, "围绕招生、课程、学员和教务形成闭环；课程详情突出价格、评价、活动状态和行动按钮。")
    add_bullet(doc, "对线下培训最有参考价值的是：网页提交报名、电脑后台办理报名、学员在个人中心查看课程和上课信息。")
    add_heading(doc, "千聊", 2)
    add_bullet(doc, "知识店铺与训练营结合，支持课表、打卡、作业、通知和学员数据跟踪。")
    add_bullet(doc, "立誉一期只取线下课次、出勤、补课、资料和进度，不增加直播、社群和复杂分销。")
    add_heading(doc, "Udemy 网页课程体验", 2)
    add_bullet(doc, "详情页集中展示评分、学习人数、学习成果、课程目录、讲师、评价与购买权益；已购课程在独立学习中心继续。")
    add_callout(doc, "调研结论", "成熟平台都把公开售课页与登录后的学习门户分开。立誉应采用顶部网站导航、宽屏课程栅格、详情页双栏报名区、学员门户和电脑后台，不采用小程序底部五栏。")
    add_body(doc, "调研来源：xiaoe-tech.com/pc_shop、youzan.com/intro/edu/function、youzan.com课程详情页说明、pc.qlchat.com/official/index、udemy.com公开课程页（访问于2026-08-26）。")

    add_page_break(doc)
    add_section_title(doc, "03  页面与功能方案", "营销入口与课程浏览")
    add_board(doc, "01-marketing-and-course.png", "图 1  学院首页与课程中心的电脑网站页面")
    add_heading(doc, "页面功能", 3)
    add_bullet(doc, "学院首页：品牌主张、近期课程、服务优势、学员学习入口和AI工具入口。")
    add_bullet(doc, "课程中心：按课程名称、开课城市和主题筛选，展示价格、课期、评分和剩余席位。")
    add_bullet(doc, "导航处理：全站使用顶部网站导航，突出课程、咨询和学习中心；登录后显示个人中心入口。")
    add_body(doc, "做法说明：主站只承担总入口，学院站使用独立页面承接课程内容和账户服务。这样既不挤占主站的信息层级，也方便后续独立增加报名、登录与后台权限。")

    add_page_break(doc)
    add_section_title(doc, "04  页面与功能方案", "课程详情与报名")
    add_board(doc, "02-detail-and-enroll.png", "图 2  从课程详情到报名人的转化路径")
    add_heading(doc, "页面功能", 3)
    add_bullet(doc, "课程详情：课程简介、适合人群、学习成果、讲师、课程安排、评价、班次和价格。")
    add_bullet(doc, "收藏与咨询：未立即报名的用户可收藏，或进入顾问咨询页继续转化。")
    add_bullet(doc, "选择上课人：支持老板本人报名，也支持从本公司员工中选择或新增员工。")
    add_bullet(doc, "确认报名：核对城市、日期、地点、上课人、备注和金额后提交。")
    add_body(doc, "一期建议：若课程仍以线下销售和人工收款为主，可先做“提交报名 + 教务确认”，不必一开始接入在线支付。这样能先解决报名信息混乱和学员账户建立问题。")

    add_page_break(doc)
    add_section_title(doc, "05  页面与功能方案", "登录与学习中心")
    add_board(doc, "03-login-and-learning.png", "图 3  学员登录与个人课程总览")
    add_heading(doc, "页面功能", 3)
    add_bullet(doc, "手机号登录：使用报名时登记的手机号识别学员；可采用短信验证码或手机号加初始密码。")
    add_bullet(doc, "课程状态：全部、未开始、进行中、已完成，支持按课程名称搜索。")
    add_bullet(doc, "学习摘要：展示课程数、已完成课次、待上课数量和下一次上课提醒。")
    add_bullet(doc, "权限逻辑：学员只能看到与本人账户绑定的课程、课次和订单。")
    add_callout(doc, "登录方式建议", "一期优先采用“手机号 + 短信验证码”，减少忘记密码和客服成本；如果短信预算暂不确定，可先使用后台生成初始密码，后续再升级。")

    add_page_break(doc)
    add_section_title(doc, "06  页面与功能方案", "课次进度与个人服务")
    add_board(doc, "04-progress-and-profile.png", "图 4  课次出勤、个人中心和报名记录")
    add_heading(doc, "页面功能", 3)
    add_bullet(doc, "课程进度：按已完成课次数计算整体进度，并展示每次课程的日期、时间、讲师和出勤状态。")
    add_bullet(doc, "补课管理：缺席或请假的课次可显示“待补课”，后续绑定补课班次。")
    add_bullet(doc, "个人中心：账号资料、课程数量、已完成课次、订单入口和客服入口。")
    add_bullet(doc, "报名记录：查看报名人、班次、付款或确认状态，并可联系教务。")
    add_body(doc, "关键规则：进度不建议由学员自行随意修改。学员端负责查看，教务端负责确认出勤；系统根据已确认课次自动计算进度，形成可信记录。")

    add_page_break(doc)
    add_section_title(doc, "07  页面与功能方案", "顾问咨询营销页")
    add_board(doc, "05-consulting.png", "图 5  顾问咨询服务的独立营销入口")
    add_heading(doc, "页面功能", 3)
    add_bullet(doc, "说明顾问服务适合的企业阶段、服务方式、周期和可交付成果。")
    add_bullet(doc, "提供“预约初次沟通”按钮，可接企业微信、表单或客服系统。")
    add_bullet(doc, "与公开课程形成互补：标准化问题进入课程，复杂问题进入顾问服务。")
    add_body(doc, "营销边界：一期不必复制竞品商城和社交裂变模块。先围绕课程报名与顾问咨询两个核心转化目标，信息更集中，也更符合立誉主站的商务定位。")

    add_page_break(doc)
    add_section_title(doc, "08  教务后台", "经营概览与课程班次")
    add_board(doc, "06-admin-overview.png", "图 6  教务经营概览与课程班次维护")
    add_heading(doc, "页面功能", 3)
    add_bullet(doc, "经营概览：在册学员、进行中班次、待确认报名、平均到课率和今日课程。")
    add_bullet(doc, "课程维护：课程标题、封面、讲师、价格、介绍和适合人群。")
    add_bullet(doc, "班次维护：城市、开课日期、地点、容量、报名人数和状态。")
    add_bullet(doc, "运营待办：新报名确认、出勤录入、请假审核和开课提醒。")
    add_body(doc, "公开课程站、学员门户和教务后台全部采用电脑网站布局。前台使用顶部主导航和宽屏内容区；教务后台使用左侧栏、工具栏和数据表，方便一次查看更多字段。窄屏只做普通网页自适应换行。")

    add_page_break(doc)
    add_section_title(doc, "09  教务后台", "学员、报名、出勤与进度")
    add_board(doc, "07-admin-students-attendance.png", "图 7  学员报名关系与批量出勤录入")
    add_heading(doc, "页面功能", 3)
    add_bullet(doc, "学员与报名：姓名、手机号、企业、当前课程、课次进度和状态。")
    add_bullet(doc, "课程分配：教务确认报名后，将学员绑定到具体课程与班次。")
    add_bullet(doc, "批量出勤：按班次和课次加载名单，设置已到、请假、缺席或待补课。")
    add_bullet(doc, "自动进度：保存出勤后，系统重算完成课次和整体百分比，学员端实时读取最新结果。")
    add_bullet(doc, "操作留痕：记录谁在什么时间修改了出勤和备注，便于出现争议时追溯。")

    add_page_break(doc)
    add_section_title(doc, "10  关键做法", "课程进度如何更新")
    add_body(doc, "课程进度的本质不是“看过视频多少”，而是线下课次是否完成。因此系统应以“课次出勤确认”为唯一可信来源，再自动汇总为课程进度。下面给出四种实现方式。")
    add_progress_table(doc)
    add_heading(doc, "推荐组合", 2)
    add_callout(
        doc,
        "一期：后台批量录入为主",
        "教务在每次培训结束后打开班次名单，批量确认出勤并保存。系统立即更新学员课次状态和整体进度；学员端只读查看。该方式业务最稳、开发风险最低，也最适合先把现有培训流程数字化。",
    )
    add_callout(
        doc,
        "二期：二维码签到 + 教务复核",
        "现场扫码提升效率，但扫码结果先进入“待确认”，由教务处理代签、迟到、临时换人和补签后再计入进度。这样兼顾实时性和准确性。",
        color="EEF8F2",
    )
    add_heading(doc, "进度计算示例", 2)
    add_body(doc, "科学分钱实战营共 6 个课次，学员已确认完成 4 个，则进度为 4 ÷ 6 = 67%。请假课次不计入完成，参加补课并由教务确认后再转为已完成。")

    add_page_break(doc)
    add_section_title(doc, "11  建设节奏", "建议分阶段实施")
    add_heading(doc, "阶段一：可用版", 2)
    add_bullet(doc, "主站新增AI工具和商学院入口。")
    add_bullet(doc, "完成公开课程、课程详情、咨询、报名、手机号登录、学习中心和课程进度。")
    add_bullet(doc, "完成课程、班次、学员、报名和后台出勤录入。")
    add_bullet(doc, "目标：让一次真实班次从报名到结业能完整跑通。")
    add_heading(doc, "阶段二：效率版", 2)
    add_bullet(doc, "二维码签到、短信提醒、请假与补课申请、Excel批量导入导出。")
    add_bullet(doc, "增加学员评价审核、班次通知和课程资料下载。")
    add_heading(doc, "阶段三：经营版", 2)
    add_bullet(doc, "根据实际业务接入支付、发票、CRM或其他已有系统。")
    add_bullet(doc, "形成课程转化、到课率、复购率和顾问咨询转化的经营报表。")
    add_callout(doc, "实施原则", "先验证一条真实业务链路，再增加支付、复杂营销和多系统集成。这样能更快上线，也能避免在业务规则未确定时投入过多开发成本。")

    add_heading(doc, "演示原型覆盖范围", 2)
    add_body(doc, "本次随方案提供一套可浏览的纯Web静态原型，包含14个电脑网站路由页面、真实风格演示数据、课程筛选、收藏、报名人选择、学习状态筛选和后台出勤保存等交互。原型用于确认页面结构和功能边界，不代表已接入生产数据库。")

    add_page_break(doc)
    add_section_title(doc, "12  待确认事项", "进入正式开发前需要甲方确认")
    add_bullet(doc, "课程是否允许用户在线直接报名，还是只提交意向后由销售或教务确认。")
    add_bullet(doc, "是否需要在线支付、退款和电子发票；若需要，使用哪一主体与支付渠道。")
    add_bullet(doc, "学员账户由报名自动创建，还是由教务批量导入；一个手机号能否管理多名员工。")
    add_bullet(doc, "课程进度是否严格按课次出勤，补课、请假和换人分别如何计算。")
    add_bullet(doc, "是否已有CRM、报名表或教务系统，需要确认是否有可用API和数据字段。")
    add_bullet(doc, "短信、企业微信、客服和域名部署分别使用哪一现有服务。")
    add_heading(doc, "本方案明确不含", 2)
    add_bullet(doc, "真实用户数据、真实订单、真实支付、真实短信和真实接口调用。")
    add_bullet(doc, "微信小程序、手机App、小程序商城、会员裂变和好友邀请等非Web交付内容。")
    add_bullet(doc, "未经确认的第三方系统集成承诺。")
    add_heading(doc, "建议下一步", 2)
    add_callout(doc, "用原型开一次需求确认会", "由甲方按“公开浏览 → 提交报名 → 手机号登录 → 查看课程 → 教务录入出勤”的顺序走一遍原型，逐项确认保留、删除或调整。确认后再输出正式开发范围、周期和报价。")

    doc.save(OUTPUT)
    print(OUTPUT)


if __name__ == "__main__":
    build()
