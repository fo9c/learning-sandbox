from pathlib import Path

from docx import Document
from docx.enum.section import WD_ORIENT
from docx.enum.table import WD_ALIGN_VERTICAL, WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Inches, Pt, RGBColor


ROOT = Path(r"C:\Users\fo9c\Documents\ChatGPT\实际工作")
INPUT = ROOT / "1688电商智能经营协同系统_研究内容_六张模拟界面版.docx"
OUTPUT = ROOT / "1688智能经营中台_研究内容与分级交付方案_精修美化版.docx"

FONT = "Microsoft YaHei"
BLACK = RGBColor(0x00, 0x00, 0x00)
BLUE = RGBColor(0xFF, 0x6A, 0x00)
BLUE_DARK = RGBColor(0x24, 0x36, 0x4B)
MUTED = RGBColor(0x6B, 0x72, 0x80)
WHITE = RGBColor(0xFF, 0xFF, 0xFF)
GREEN = RGBColor(0x16, 0xA7, 0x65)
AMBER = RGBColor(0xD9, 0x77, 0x06)
ORANGE_SOFT = "FFF3E8"
NAVY_SOFT = "EEF2F6"
GRAY_SOFT = "F7F8FA"


def set_yahei(run, size=None, bold=None, color=None, italic=None):
    run.font.name = FONT
    rpr = run._element.get_or_add_rPr()
    rfonts = rpr.get_or_add_rFonts()
    for key in ("eastAsia", "ascii", "hAnsi"):
        rfonts.set(qn(f"w:{key}"), FONT)
    if size is not None:
        run.font.size = Pt(size)
    if bold is not None:
        run.bold = bold
    if color is not None:
        run.font.color.rgb = color
    if italic is not None:
        run.italic = italic


def clear_paragraph(paragraph):
    for run in list(paragraph.runs):
        paragraph._p.remove(run._r)


def set_paragraph_shading(paragraph, fill):
    ppr = paragraph._p.get_or_add_pPr()
    shd = ppr.find(qn("w:shd"))
    if shd is None:
        shd = OxmlElement("w:shd")
        ppr.append(shd)
    shd.set(qn("w:fill"), fill)
    shd.set(qn("w:val"), "clear")


def set_paragraph_border(paragraph, side="bottom", color="FF6A00", size="10", space="4"):
    ppr = paragraph._p.get_or_add_pPr()
    pbdr = ppr.find(qn("w:pBdr"))
    if pbdr is None:
        pbdr = OxmlElement("w:pBdr")
        ppr.append(pbdr)
    edge = pbdr.find(qn(f"w:{side}"))
    if edge is None:
        edge = OxmlElement(f"w:{side}")
        pbdr.append(edge)
    edge.set(qn("w:val"), "single")
    edge.set(qn("w:sz"), size)
    edge.set(qn("w:space"), space)
    edge.set(qn("w:color"), color)


def add_page_field(paragraph):
    paragraph.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    run = paragraph.add_run("第 ")
    set_yahei(run, size=9, color=MUTED)
    fld_begin = OxmlElement("w:fldChar")
    fld_begin.set(qn("w:fldCharType"), "begin")
    instr = OxmlElement("w:instrText")
    instr.set(qn("xml:space"), "preserve")
    instr.text = " PAGE "
    fld_sep = OxmlElement("w:fldChar")
    fld_sep.set(qn("w:fldCharType"), "separate")
    placeholder = OxmlElement("w:t")
    placeholder.text = "1"
    fld_end = OxmlElement("w:fldChar")
    fld_end.set(qn("w:fldCharType"), "end")
    run._r.extend([fld_begin, instr, fld_sep, placeholder, fld_end])
    tail = paragraph.add_run(" 页")
    set_yahei(tail, size=9, color=MUTED)


def set_cell_shading(cell, fill):
    tcpr = cell._tc.get_or_add_tcPr()
    shd = tcpr.find(qn("w:shd"))
    if shd is None:
        shd = OxmlElement("w:shd")
        tcpr.append(shd)
    shd.set(qn("w:fill"), fill)
    shd.set(qn("w:val"), "clear")


def set_cell_margins(cell, top=110, start=120, bottom=110, end=120):
    tcpr = cell._tc.get_or_add_tcPr()
    tcmar = tcpr.find(qn("w:tcMar"))
    if tcmar is None:
        tcmar = OxmlElement("w:tcMar")
        tcpr.append(tcmar)
    for side, value in (("top", top), ("start", start), ("bottom", bottom), ("end", end)):
        node = tcmar.find(qn(f"w:{side}"))
        if node is None:
            node = OxmlElement(f"w:{side}")
            tcmar.append(node)
        node.set(qn("w:w"), str(value))
        node.set(qn("w:type"), "dxa")


def set_table_geometry(table, widths_dxa):
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    table.autofit = False
    tblpr = table._tbl.tblPr
    tblw = tblpr.find(qn("w:tblW"))
    if tblw is None:
        tblw = OxmlElement("w:tblW")
        tblpr.append(tblw)
    tblw.set(qn("w:w"), str(sum(widths_dxa)))
    tblw.set(qn("w:type"), "dxa")
    tblind = tblpr.find(qn("w:tblInd"))
    if tblind is None:
        tblind = OxmlElement("w:tblInd")
        tblpr.append(tblind)
    tblind.set(qn("w:w"), "120")
    tblind.set(qn("w:type"), "dxa")
    layout = tblpr.find(qn("w:tblLayout"))
    if layout is None:
        layout = OxmlElement("w:tblLayout")
        tblpr.append(layout)
    layout.set(qn("w:type"), "fixed")

    grid = table._tbl.tblGrid
    for child in list(grid):
        grid.remove(child)
    for width in widths_dxa:
        col = OxmlElement("w:gridCol")
        col.set(qn("w:w"), str(width))
        grid.append(col)

    for row in table.rows:
        for index, cell in enumerate(row.cells):
            width = widths_dxa[index]
            tcpr = cell._tc.get_or_add_tcPr()
            tcw = tcpr.find(qn("w:tcW"))
            if tcw is None:
                tcw = OxmlElement("w:tcW")
                tcpr.append(tcw)
            tcw.set(qn("w:w"), str(width))
            tcw.set(qn("w:type"), "dxa")
            set_cell_margins(cell)
            cell.vertical_alignment = WD_ALIGN_VERTICAL.CENTER


def set_repeat_table_header(row):
    trpr = row._tr.get_or_add_trPr()
    flag = OxmlElement("w:tblHeader")
    flag.set(qn("w:val"), "true")
    trpr.append(flag)


def style_table(table, header_fill="24364B", first_col_fill="FFF3E8"):
    set_repeat_table_header(table.rows[0])
    for row_index, row in enumerate(table.rows):
        for col_index, cell in enumerate(row.cells):
            if row_index == 0:
                set_cell_shading(cell, header_fill)
            elif col_index == 0:
                set_cell_shading(cell, first_col_fill)
            elif row_index % 2 == 0:
                set_cell_shading(cell, GRAY_SOFT)
            for paragraph in cell.paragraphs:
                paragraph.paragraph_format.first_line_indent = Pt(0)
                paragraph.paragraph_format.space_before = Pt(0)
                paragraph.paragraph_format.space_after = Pt(0)
                paragraph.paragraph_format.line_spacing = 1.15
                if row_index == 0:
                    paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER
                for run in paragraph.runs:
                    set_yahei(
                        run,
                        size=9.5 if row_index else 10,
                        bold=True if row_index == 0 or col_index == 0 else False,
                        color=WHITE if row_index == 0 else BLACK,
                    )


def set_body_text(paragraph, size=11, color=BLACK, indent=True):
    paragraph.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
    paragraph.paragraph_format.first_line_indent = Pt(22) if indent else Pt(0)
    paragraph.paragraph_format.space_before = Pt(0)
    paragraph.paragraph_format.space_after = Pt(8)
    paragraph.paragraph_format.line_spacing = 1.33
    paragraph.paragraph_format.widow_control = True
    for run in paragraph.runs:
        set_yahei(run, size=size, color=color)


def add_labeled_paragraph(doc, label, text, color=BLACK):
    paragraph = doc.add_paragraph(style="Normal")
    paragraph.paragraph_format.first_line_indent = Pt(22)
    paragraph.paragraph_format.space_after = Pt(7)
    paragraph.paragraph_format.line_spacing = 1.28
    label_run = paragraph.add_run(label)
    set_yahei(label_run, size=11, bold=True, color=color)
    text_run = paragraph.add_run(text)
    set_yahei(text_run, size=11, color=BLACK)
    return paragraph


def add_heading(doc, text, level):
    paragraph = doc.add_heading(text, level=level)
    paragraph.paragraph_format.first_line_indent = Pt(0)
    paragraph.paragraph_format.keep_with_next = True
    paragraph.paragraph_format.keep_together = True
    for run in paragraph.runs:
        set_yahei(run, size=16 if level == 1 else 13, bold=True, color=BLUE_DARK)
    if level == 1:
        set_paragraph_border(paragraph, side="bottom", color="FF6A00", size="12", space="5")
    return paragraph


def style_level_heading(paragraph, fill, accent):
    paragraph.paragraph_format.space_before = Pt(14)
    paragraph.paragraph_format.space_after = Pt(8)
    paragraph.paragraph_format.left_indent = Pt(8)
    paragraph.paragraph_format.right_indent = Pt(4)
    set_paragraph_shading(paragraph, fill)
    set_paragraph_border(paragraph, side="left", color=accent, size="18", space="5")
    for run in paragraph.runs:
        set_yahei(run, size=13, bold=True, color=BLUE_DARK)


def move_after(reference, paragraphs):
    current = reference
    for paragraph in paragraphs:
        current.addnext(paragraph._p)
        current = paragraph._p


def add_cover(doc):
    title = doc.paragraphs[0]
    subtitle = doc.paragraphs[1]

    clear_paragraph(title)
    title.alignment = WD_ALIGN_PARAGRAPH.CENTER
    title.paragraph_format.first_line_indent = Pt(0)
    title.paragraph_format.space_before = Pt(90)
    title.paragraph_format.space_after = Pt(10)
    set_paragraph_border(title, side="top", color="FF6A00", size="18", space="14")
    brand = title.add_run("1688")
    set_yahei(brand, size=30, bold=True, color=BLUE)
    name = title.add_run("智能经营中台")
    set_yahei(name, size=30, bold=True, color=BLUE_DARK)

    clear_paragraph(subtitle)
    subtitle.alignment = WD_ALIGN_PARAGRAPH.CENTER
    subtitle.paragraph_format.first_line_indent = Pt(0)
    subtitle.paragraph_format.space_after = Pt(24)
    run = subtitle.add_run("研究内容与分级交付方案")
    set_yahei(run, size=16, bold=True, color=BLUE_DARK)

    tagline = doc.add_paragraph()
    tagline.alignment = WD_ALIGN_PARAGRAPH.CENTER
    tagline.paragraph_format.first_line_indent = Pt(0)
    tagline.paragraph_format.space_after = Pt(30)
    run = tagline.add_run("老板单人主用  ·  多Agent协作  ·  分级交付")
    set_yahei(run, size=11, bold=True, color=BLUE)

    target = doc.add_paragraph()
    target.alignment = WD_ALIGN_PARAGRAPH.CENTER
    target.paragraph_format.first_line_indent = Pt(0)
    target.paragraph_format.space_before = Pt(8)
    target.paragraph_format.space_after = Pt(8)
    set_paragraph_shading(target, ORANGE_SOFT)
    set_paragraph_border(target, side="left", color="FF6A00", size="18", space="6")
    run = target.add_run("交付定位：Level 0 开发验证节点  →  Level 1 老板可用目标  →  Level 2 外部商品化目标")
    set_yahei(run, size=11, bold=True, color=BLUE_DARK)

    note = doc.add_paragraph()
    note.alignment = WD_ALIGN_PARAGRAPH.CENTER
    note.paragraph_format.first_line_indent = Pt(0)
    note.paragraph_format.space_before = Pt(14)
    note.paragraph_format.space_after = Pt(54)
    run = note.add_run("本稿用于说明拟建平台的功能、业务逻辑、数据流转和交付成熟度；界面与数据均为模拟信息。")
    set_yahei(run, size=9.5, color=MUTED)

    version = doc.add_paragraph()
    version.alignment = WD_ALIGN_PARAGRAPH.CENTER
    version.paragraph_format.first_line_indent = Pt(0)
    version.paragraph_format.space_after = Pt(0)
    run = version.add_run("交付稿  ·  2026年8月")
    set_yahei(run, size=10, bold=True, color=BLUE_DARK)

    page_break = doc.add_paragraph()
    page_break.paragraph_format.first_line_indent = Pt(0)
    page_break.add_run().add_break()
    page_break.runs[0]._element.br_lst[0].set(qn("w:type"), "page")

    move_after(subtitle._p, [tagline, target, note, version, page_break])


def configure_document(doc):
    section = doc.sections[0]
    section.orientation = WD_ORIENT.PORTRAIT
    section.page_width = Inches(8.5)
    section.page_height = Inches(11)
    section.top_margin = Inches(1.0)
    section.bottom_margin = Inches(1.0)
    section.left_margin = Inches(1.0)
    section.right_margin = Inches(1.0)
    section.header_distance = Inches(0.492)
    section.footer_distance = Inches(0.492)
    section.different_first_page_header_footer = True

    header = section.header
    hp = header.paragraphs[0]
    clear_paragraph(hp)
    hp.alignment = WD_ALIGN_PARAGRAPH.LEFT
    hp.paragraph_format.first_line_indent = Pt(0)
    hp.paragraph_format.space_after = Pt(3)
    hr = hp.add_run("1688智能经营中台  |  研究内容与分级交付方案")
    set_yahei(hr, size=9, color=MUTED)
    set_paragraph_border(hp, side="bottom", color="FFB37A", size="6", space="3")

    first_header = section.first_page_header
    clear_paragraph(first_header.paragraphs[0])

    footer = section.footer
    clear_paragraph(footer.paragraphs[0])
    add_page_field(footer.paragraphs[0])
    first_footer = section.first_page_footer
    clear_paragraph(first_footer.paragraphs[0])
    add_page_field(first_footer.paragraphs[0])

    normal = doc.styles["Normal"]
    normal.font.name = FONT
    normal._element.rPr.rFonts.set(qn("w:eastAsia"), FONT)
    normal._element.rPr.rFonts.set(qn("w:ascii"), FONT)
    normal._element.rPr.rFonts.set(qn("w:hAnsi"), FONT)
    normal.font.size = Pt(11)
    normal.font.color.rgb = BLACK
    normal.paragraph_format.first_line_indent = Pt(22)
    normal.paragraph_format.space_before = Pt(0)
    normal.paragraph_format.space_after = Pt(8)
    normal.paragraph_format.line_spacing = 1.33

    for name, size, before, after in (("Heading 1", 16, 18, 10), ("Heading 2", 13, 12, 6)):
        style = doc.styles[name]
        style.font.name = FONT
        style._element.rPr.rFonts.set(qn("w:eastAsia"), FONT)
        style._element.rPr.rFonts.set(qn("w:ascii"), FONT)
        style._element.rPr.rFonts.set(qn("w:hAnsi"), FONT)
        style.font.size = Pt(size)
        style.font.bold = True
        style.font.color.rgb = BLUE_DARK
        style.paragraph_format.first_line_indent = Pt(0)
        style.paragraph_format.space_before = Pt(before)
        style.paragraph_format.space_after = Pt(after)
        style.paragraph_format.keep_with_next = True

    caption = doc.styles["Caption"]
    caption.font.name = FONT
    caption._element.rPr.rFonts.set(qn("w:eastAsia"), FONT)
    caption.font.size = Pt(9.5)
    caption.font.color.rgb = MUTED
    caption.paragraph_format.first_line_indent = Pt(0)
    caption.paragraph_format.space_before = Pt(3)
    caption.paragraph_format.space_after = Pt(9)


def polish_existing_content(doc):
    for index, paragraph in enumerate(doc.paragraphs):
        text = paragraph.text.strip()
        if not text:
            continue
        if paragraph.style.name == "Heading 1":
            paragraph.paragraph_format.first_line_indent = Pt(0)
            paragraph.paragraph_format.keep_with_next = True
            for run in paragraph.runs:
                set_yahei(run, size=16, bold=True, color=BLUE_DARK)
            set_paragraph_border(paragraph, side="bottom", color="FF6A00", size="12", space="5")
        elif paragraph.style.name == "Heading 2":
            paragraph.paragraph_format.first_line_indent = Pt(0)
            paragraph.paragraph_format.keep_with_next = True
            for run in paragraph.runs:
                set_yahei(run, size=13, bold=True, color=BLUE_DARK)
        elif paragraph.style.name == "Caption":
            paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER
            paragraph.paragraph_format.first_line_indent = Pt(0)
            paragraph.paragraph_format.keep_with_next = False
            for run in paragraph.runs:
                set_yahei(run, size=9.5, color=MUTED)
        elif "<a:blip" in paragraph._p.xml:
            paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER
            paragraph.paragraph_format.first_line_indent = Pt(0)
            paragraph.paragraph_format.keep_with_next = True
        elif index > 6:
            set_body_text(paragraph)

    for paragraph in doc.paragraphs:
        if paragraph.text.startswith("本项目拟构建一套面向1688"):
            paragraph.text = (
                "本项目拟构建“1688智能经营中台”，面向1688及相关店铺经营场景，以老板单人主用为核心，"
                "将资料整理、任务跟踪、供应商信息、成本利润测算、商品准备、选品分析、店铺经营观察和结果复盘集中到统一Web工作台中。"
                "平台以老板提出的经营目标、临时问题或定时任务为入口，帮助老板更快看清经营状态、减少重复查找和人工汇总，"
                "并对关键经营事项作出有证据、可追溯的本人确认。"
            )
            set_body_text(paragraph)
            break

    for paragraph in doc.paragraphs:
        if paragraph.text.startswith("平台功能按照实现稳定性和业务复杂度进行排列"):
            paragraph.text = (
                "平台功能按照实现稳定性和业务复杂度进行排列。靠前模块主要使用人工录入、文件导入、固定规则和单一数据来源，"
                "先满足Level 0开发验证与Level 1老板独立使用；靠后模块需要组合更多外部数据、跨模块流程和多Agent协作，"
                "逐步为Level 2外部商品化交付建立标准化能力。模块编号表示建议建设顺序，不代表商品经营的真实先后关系。"
            )
            set_body_text(paragraph)
            break


def add_delivery_sections(doc):
    doc.add_page_break()
    add_heading(doc, "五、交付阶段与成果等级", 1)
    intro = doc.add_paragraph(
        "平台采用Level 0、Level 1、Level 2三级交付成熟度。三个等级不是彼此割裂的版本，而是同一套核心功能、数据能力和运行保障逐级完善的过程。"
        "Level 0验证流程能否跑通，Level 1验证老板能否脱离开发者独立使用，Level 2验证系统能否被标准化地交付给外部客户。"
    )
    set_body_text(intro)

    target = doc.add_paragraph()
    target.paragraph_format.first_line_indent = Pt(22)
    target.paragraph_format.space_before = Pt(4)
    target.paragraph_format.space_after = Pt(10)
    target.paragraph_format.line_spacing = 1.25
    set_paragraph_shading(target, ORANGE_SOFT)
    set_paragraph_border(target, side="left", color="FF6A00", size="18", space="5")
    r1 = target.add_run("建议交付基准：")
    set_yahei(r1, size=11, bold=True, color=BLUE_DARK)
    r2 = target.add_run("Level 0作为开发验证节点，Level 1作为本项目正式交付目标，Level 2作为后续外部商品化目标。")
    set_yahei(r2, size=11, color=BLACK)

    level_heading = add_heading(doc, "（一）Level 0：开发验证级", 2)
    style_level_heading(level_heading, NAVY_SOFT, "6B7C93")
    add_labeled_paragraph(doc, "交付目标：", "由开发者完成环境配置和系统启动，使用模拟数据或少量真实脱敏数据跑通一条完整经营流程。")
    add_labeled_paragraph(doc, "主要产物：", "可启动的Web端原型、源代码与配置模板、模拟数据、核心模块页面、固定规则计算、Agent任务串联、运行说明和已知问题清单。")
    add_labeled_paragraph(doc, "验收边界：", "开发者能够按照说明完成“创建目标—形成候选—补充供应商—Gate1测算—老板确认—生成上架草稿—回收经营反馈”的演示流程；任务状态可以保存，错误能够记录，外部平台动作允许采用模拟或人工导入方式。")

    level_heading = add_heading(doc, "（二）Level 1：老板可用级", 2)
    style_level_heading(level_heading, ORANGE_SOFT, "FF6A00")
    add_labeled_paragraph(doc, "交付目标：", "老板无需开发者陪同即可登录系统，完成日常查看、录入、确认、跟踪、复盘和数据导出。")
    add_labeled_paragraph(doc, "主要产物：", "稳定可访问的Web系统、老板账号、完整核心功能模块、数据导入与导出、任务和结果记录、关键事项确认、异常提示、备份恢复、使用手册与部署运维说明。")
    add_labeled_paragraph(doc, "验收边界：", "核心流程可被重复使用，页面状态与后台记录一致；关键经营动作必须经过老板确认；常见错误具有可理解提示；报价、测算、任务和经营结果能够追溯来源并导出；系统重启后核心数据与任务状态不丢失。")

    level_heading = add_heading(doc, "（三）Level 2：外部商品化交付级", 2)
    style_level_heading(level_heading, "EAF7F2", "16A765")
    add_labeled_paragraph(doc, "交付目标：", "在保持单个客户以老板为核心使用者的前提下，使系统能够被标准化安装、配置并交付给不同外部客户。")
    add_labeled_paragraph(doc, "主要产物：", "标准安装包或云端交付方案、客户与数据隔离、可配置规则、初始化向导、接口适配层、版本升级与回滚、运行监控、日志审计、授权与计费基础、客户文档、培训材料及售后支持流程。")
    add_labeled_paragraph(doc, "验收边界：", "能够在全新环境完成客户初始化和部署；不同客户数据相互隔离；版本可以升级与回滚；关键故障能够监控、告警和恢复；外部客户按照交付手册可完成启用、日常使用与问题反馈。")

    add_heading(doc, "（四）三级能力对照", 2)
    rows = [
        ["能力维度", "Level 0 开发验证", "Level 1 老板可用", "Level 2 商品化交付"],
        ["Web端系统", "开发环境可启动，可演示核心页面", "稳定访问，老板可独立完成日常操作", "支持标准部署、客户初始化和版本管理"],
        ["核心功能模块", "打通主要模块与一条完整流程", "核心模块可持续使用并形成经营闭环", "模块可配置、可扩展并适配不同客户"],
        ["数据能力", "模拟数据或少量脱敏数据，可保存状态", "支持导入、记录、查询、导出与备份", "支持客户隔离、迁移、审计与生命周期管理"],
        ["Agent协作", "按预设任务链完成调用和结果汇总", "围绕老板任务稳定协作并保留证据", "支持能力配置、监控、限额和客户级策略"],
        ["外部系统", "模拟接口、文件导入或人工执行", "在授权条件下接入必要接口并保留回读", "形成标准连接器、适配规范和失败降级机制"],
        ["安全控制", "基础密钥保护与错误日志", "老板确认、数据备份、操作记录和权限边界", "客户隔离、审计、合规、授权和安全运维"],
        ["文档与支持", "运行说明、配置模板、已知问题", "用户手册、部署文档、备份恢复与验收记录", "客户交付包、培训、升级、SLA与售后流程"],
    ]
    table = doc.add_table(rows=len(rows), cols=4)
    for r_idx, row in enumerate(rows):
        for c_idx, text in enumerate(row):
            table.cell(r_idx, c_idx).text = text
    set_table_geometry(table, [1800, 2520, 2520, 2520])
    style_table(table)

    add_heading(doc, "（五）阶段推进原则", 2)
    p = doc.add_paragraph(
        "每一级进入验收前，先冻结本级范围、输入数据、演示流程和验收证据。未完成Level 0流程跑通前，不投入复杂外部接口；"
        "未达到Level 1老板独立使用前，不对外承诺商品化；进入Level 2后，重点从“功能是否存在”转向“能否复制交付、稳定运维、隔离客户数据并持续升级”。"
    )
    set_body_text(p)

    doc.add_page_break()
    add_heading(doc, "六、最终交付包与验收方式", 1)
    p = doc.add_paragraph(
        "最终交付包随目标等级逐级扩展，但所有交付都应形成可检查的文件、系统状态或演示证据，不能只以界面截图和文字说明代替实际成果。"
    )
    set_body_text(p)

    rows = [
        ["交付类别", "交付内容", "验收证据"],
        ["系统与环境", "Web端系统、运行环境、配置模板、启动与停止方式", "现场或录屏启动，访问指定页面并完成登录"],
        ["功能与流程", "目标任务、供应商、财务测算、商品准备、选品、经营反馈及确认机制", "按统一测试场景完成端到端操作并保存结果"],
        ["数据与记录", "数据导入、结构化存储、来源记录、查询、导出、备份与恢复", "提供样例数据、导入导出文件和恢复验证记录"],
        ["Agent与规则", "Agent任务链、使用规则、计算口径、异常暂停和人工接管", "展示任务日志、规则版本、计算结果及人工确认记录"],
        ["文档与测试", "用户手册、部署文档、测试用例、验收记录、已知问题和版本说明", "文档齐全，关键用例通过，遗留问题有边界和处理计划"],
        ["运维与支持", "监控、日志、升级、回滚、故障恢复和支持方式", "按目标等级完成一次故障处理或升级回滚演练"],
    ]
    table = doc.add_table(rows=len(rows), cols=3)
    for r_idx, row in enumerate(rows):
        for c_idx, text in enumerate(row):
            table.cell(r_idx, c_idx).text = text
    set_table_geometry(table, [1800, 4140, 3420])
    style_table(table)

    add_heading(doc, "（一）推荐验收场景", 2)
    p = doc.add_paragraph(
        "验收以一条真实业务逻辑完整、但数据可脱敏的商品经营场景为主线：老板创建选品目标，系统形成候选商品并补充供应商条件，"
        "财务模块完成Gate1测算，老板确认后生成商品准备与上架草稿，随后导入订单、广告、库存或售后数据，完成经营问题识别与Gate2/Gate3复盘，"
        "最终形成下一轮任务。每一步均应保留输入、输出、状态、时间、数据来源和老板确认结果。"
    )
    set_body_text(p)

    add_heading(doc, "（二）交付声明", 2)
    p = doc.add_paragraph(
        "本方案中的等级用于定义交付成熟度，不代表1688、店铺、ERP、PIM或其他外部平台已经开放全部接口。"
        "具体项目应在合同、任务书或阶段计划中明确目标等级、交付范围、验收数据和外部依赖；未列入目标等级的商品化能力不视为当前阶段默认承诺。"
    )
    set_body_text(p)
    p.paragraph_format.first_line_indent = Pt(0)
    p.paragraph_format.left_indent = Pt(10)
    p.paragraph_format.right_indent = Pt(8)
    set_paragraph_shading(p, ORANGE_SOFT)
    set_paragraph_border(p, side="left", color="FF6A00", size="18", space="6")


def main():
    doc = Document(INPUT)
    configure_document(doc)
    add_cover(doc)
    polish_existing_content(doc)
    add_delivery_sections(doc)

    doc.core_properties.title = "1688智能经营中台—研究内容与分级交付方案（精修美化版）"
    doc.core_properties.subject = "老板单人主用、多Agent协作、功能模块、数据流转与Level 0-2分级交付"
    doc.core_properties.author = ""
    doc.core_properties.keywords = "1688, 智能经营中台, Agent, 老板单人使用, 分级交付, Level 0, Level 1, Level 2"
    doc.save(OUTPUT)
    print(OUTPUT)


if __name__ == "__main__":
    main()
