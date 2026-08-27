from pathlib import Path
from math import atan2, cos, sin, pi

from PIL import Image, ImageDraw, ImageFont
from docx import Document
from docx.enum.table import WD_CELL_VERTICAL_ALIGNMENT, WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Inches, Pt, RGBColor

import _build_1688_technical_selection as source


ROOT = Path(r"C:\Users\fo9c\Documents\ChatGPT\实际工作")
ASSET_DIR = ROOT / "_技术选型_竖版图表"
ASSET_DIR.mkdir(parents=True, exist_ok=True)
PREVIOUS_FIGURE_DIR = ROOT / "_技术选型_图表"
PROJECT_FIGURE_DIR = ROOT / "_研究内容编制_现代UI"
OUTPUT = ROOT / "1688电商智能经营协同系统_技术选型与功能数据流方案_修订版.docx"
SOURCE_DOC = "1688电商智能经营协同系统_研究内容_单人版_现代UI修订.docx"

FONT_REGULAR = r"C:\Windows\Fonts\msyh.ttc"
FONT_BOLD = r"C:\Windows\Fonts\msyhbd.ttc"

NAVY = "173B65"
BLUE = "2E74B5"
TEXT = "26354A"
GRAY = "667085"
MID_GRAY = "D7DEE7"
LIGHT_GRAY = "F2F4F7"
WHITE = "FFFFFF"
ORANGE = "D97A1E"
LIGHT_ORANGE = "FFF3E7"
GREEN = "2F8B57"
LIGHT_GREEN = "EBF7F0"
PURPLE = "6B5BB5"
LIGHT_PURPLE = "F1EEFA"
RED = "C44747"
LIGHT_RED = "FCEEEF"
LIGHT_BLUE = "EAF3FB"


def rgb(value):
    return tuple(int(value[i:i + 2], 16) for i in (0, 2, 4))


def font(size, bold=False):
    return ImageFont.truetype(FONT_BOLD if bold else FONT_REGULAR, size=size)


def text_size(draw, text, fnt):
    box = draw.textbbox((0, 0), text, font=fnt)
    return box[2] - box[0], box[3] - box[1]


def split_wrapped(draw, text, fnt, max_width, max_lines=5):
    output = []
    for explicit in str(text).split("\n"):
        current = ""
        for ch in explicit:
            candidate = current + ch
            if text_size(draw, candidate, fnt)[0] <= max_width:
                current = candidate
            else:
                if current:
                    output.append(current)
                current = ch
        if current:
            output.append(current)
    if len(output) > max_lines:
        output = output[:max_lines]
        while output[-1] and text_size(draw, output[-1] + "…", fnt)[0] > max_width:
            output[-1] = output[-1][:-1]
        output[-1] += "…"
    return output


def centered_text(draw, box, text, size=31, color=TEXT, bold=True, max_lines=5, gap=7):
    x1, y1, x2, y2 = box
    fnt = font(size, bold)
    lines = split_wrapped(draw, text, fnt, x2 - x1 - 34, max_lines)
    heights = [text_size(draw, line, fnt)[1] for line in lines]
    total = sum(heights) + max(0, len(lines) - 1) * gap
    y = y1 + (y2 - y1 - total) / 2
    for line, h in zip(lines, heights):
        w, _ = text_size(draw, line, fnt)
        draw.text((x1 + (x2 - x1 - w) / 2, y), line, font=fnt, fill=rgb(color))
        y += h + gap


def rounded(draw, box, fill, outline, radius=22, width=4):
    draw.rounded_rectangle(box, radius=radius, fill=rgb(fill), outline=rgb(outline), width=width)


def vertical_arrow(draw, x, y1, y2, color=GRAY, width=5, dashed=False, head=18):
    if dashed:
        y = y1
        while y < y2 - head:
            draw.line((x, y, x, min(y + 18, y2 - head)), fill=rgb(color), width=width)
            y += 31
    else:
        draw.line((x, y1, x, y2), fill=rgb(color), width=width)
    draw.polygon([(x, y2), (x - head // 2, y2 - head), (x + head // 2, y2 - head)], fill=rgb(color))


TYPE_STYLE = {
    "human": (LIGHT_ORANGE, ORANGE),
    "service": (LIGHT_BLUE, BLUE),
    "rule": (LIGHT_GREEN, GREEN),
    "agent": (LIGHT_PURPLE, PURPLE),
    "data": (LIGHT_GRAY, GRAY),
    "external": (LIGHT_RED, RED),
}


def draw_vertical_flow(path, title, subtitle, steps, cross_link, boundary):
    width, height = 1300, 1680
    img = Image.new("RGB", (width, height), rgb("FAFCFE"))
    draw = ImageDraw.Draw(img)
    title_size = 43
    while title_size > 30 and text_size(draw, title, font(title_size, True))[0] > 1170:
        title_size -= 1
    draw.text((65, 42), title, font=font(title_size, True), fill=rgb(NAVY))
    subtitle_lines = split_wrapped(draw, subtitle, font(22), 1170, 2)
    sy = 100
    for line in subtitle_lines:
        draw.text((65, sy), line, font=font(22), fill=rgb(GRAY))
        sy += 31

    start_y, box_h, gap = 235, 140, 45
    x1, x2 = 205, 1095
    center_x = width // 2
    boxes = []
    for idx, (label, kind) in enumerate(steps):
        y1 = start_y + idx * (box_h + gap)
        y2 = y1 + box_h
        fill, border = TYPE_STYLE[kind]
        draw.rounded_rectangle((x1 + 7, y1 + 8, x2 + 7, y2 + 8), radius=24, fill=rgb("E8EDF3"))
        rounded(draw, (x1, y1, x2, y2), fill, border, 24, 4)
        draw.text((x1 + 22, y1 + 15), f"{idx + 1:02d}", font=font(21, True), fill=rgb(border))
        centered_text(draw, (x1 + 65, y1 + 10, x2 - 30, y2 - 10), label, 30, TEXT, True, 4, 7)
        boxes.append((x1, y1, x2, y2))
        if idx < len(steps) - 1:
            vertical_arrow(draw, center_x, y2 + 5, y2 + gap - 6, GRAY, 5, False, 17)

    last = boxes[-1]
    cross_y1, cross_y2 = 1360, 1465
    vertical_arrow(draw, center_x, last[3] + 5, cross_y1 - 7, PURPLE, 4, True, 16)
    rounded(draw, (150, cross_y1, 1150, cross_y2), LIGHT_BLUE, BLUE, 20, 3)
    centered_text(draw, (170, cross_y1 + 5, 1130, cross_y2 - 5), cross_link, 24, TEXT, True, 3, 5)

    rounded(draw, (65, 1505, 1235, 1630), WHITE, MID_GRAY, 17, 2)
    draw.text((88, 1528), "边界", font=font(20, True), fill=rgb(NAVY))
    boundary_lines = split_wrapped(draw, boundary, font(20), 1020, 3)
    by = 1525
    for line in boundary_lines:
        draw.text((170, by), line, font=font(20), fill=rgb(TEXT))
        by += 31
    img.save(path, quality=95)


def draw_component_chain(path):
    steps = [
        ("输入接收：老板对话、文件上传、定时任务或授权接口事件", "human"),
        ("业务系统接入：身份校验、任务编号、格式校验、原始数据留存", "service"),
        ("OpenClaw主管Agent理解目标并选择对应子Agent", "agent"),
        ("子Agent读取规则与证据，形成结构化分析或执行计划", "agent"),
        ("n8n编排调用业务API、外部接口、等待、并行和失败重试", "service"),
        ("业务系统完成确定性计算、权限校验和人工确认控制", "rule"),
        ("集成网关执行获批动作并回读外部系统实际结果", "external"),
        ("结果与证据归档，推送到界面，任务完成后进入待命状态", "data"),
    ]
    width, height = 1300, 1680
    img = Image.new("RGB", (width, height), rgb("FAFCFE"))
    draw = ImageDraw.Draw(img)
    draw.text((65, 42), "内部组件完整业务流转链路", font=font(43, True), fill=rgb(NAVY))
    draw.text((65, 101), "从输入接收、Agent分析、流程编排到结果归档的闭环", font=font(22), fill=rgb(GRAY))
    start_y, box_h, gap = 190, 125, 34
    x1, x2 = 160, 1140
    cx = width // 2
    for idx, (label, kind) in enumerate(steps):
        y1 = start_y + idx * (box_h + gap)
        y2 = y1 + box_h
        fill, border = TYPE_STYLE[kind]
        rounded(draw, (x1, y1, x2, y2), fill, border, 22, 4)
        draw.text((x1 + 20, y1 + 14), f"{idx + 1:02d}", font=font(20, True), fill=rgb(border))
        centered_text(draw, (x1 + 65, y1 + 8, x2 - 25, y2 - 8), label, 27, TEXT, True, 3, 5)
        if idx < len(steps) - 1:
            vertical_arrow(draw, cx, y2 + 4, y2 + gap - 5, GRAY, 5, False, 15)
    rounded(draw, (65, 1500, 1235, 1625), WHITE, MID_GRAY, 17, 2)
    centered_text(draw, (85, 1510, 1215, 1615),
                  "异常处理贯穿全程：数据不足、权限错误、验证码、接口超时或结果不一致时，流程暂停并转人工处理；不得绕过限制继续执行。",
                  20, TEXT, True, 3, 5)
    img.save(path, quality=95)


def draw_agent_map(path):
    width, height = 1300, 1680
    img = Image.new("RGB", (width, height), rgb("FAFCFE"))
    draw = ImageDraw.Draw(img)
    draw.text((65, 42), "OpenClaw内部子Agent划分", font=font(43, True), fill=rgb(NAVY))
    draw.text((65, 101), "主管负责路由与汇总，子Agent按业务边界调用受控Tools", font=font(22), fill=rgb(GRAY))

    rounded(draw, (260, 185, 1040, 345), LIGHT_PURPLE, PURPLE, 24, 4)
    centered_text(draw, (280, 195, 1020, 335), "经营主管Agent\n接收目标｜选择子Agent｜合并结果｜触发确认", 30, TEXT, True, 4, 7)
    draw.line((650, 345, 650, 1490), fill=rgb(PURPLE), width=5)

    agents = [
        ("目标任务Agent", "目标结构化、任务拆分与状态说明", "任务API、n8n、消息通道"),
        ("知识规则Agent", "资料检索、规则引用与冲突提示", "知识库、对象存储、规则API"),
        ("选品分析Agent", "候选比较、理由与验证计划", "授权市场数据、供应商、Gate1"),
        ("供应商Agent", "报价、MOQ、交期、样品与风险比较", "ERP/PIM、文件导入、供应商API"),
        ("商品准备Agent", "标题素材、字段与上架草稿", "PIM、素材库、多模态模型、平台草稿接口"),
        ("运营分析Agent", "订单、广告、库存、客服、质量趋势解释", "ERP、店铺、广告、客服接口"),
        ("财务解释Agent", "解释Gate结果与情景差异，不负责计算", "财务计算API、公式版本、经营事实"),
        ("风险审查Agent", "证据完整性、反例、权限与异常复核", "确认中心、审计日志、监控告警"),
    ]
    positions = [(85, 430), (675, 430), (85, 690), (675, 690), (85, 950), (675, 950), (85, 1210), (675, 1210)]
    for (name, scope, external), (x, y) in zip(agents, positions):
        x2, y2 = x + 540, y + 215
        rounded(draw, (x, y, x2, y2), WHITE, PURPLE, 20, 3)
        draw.text((x + 20, y + 18), name, font=font(25, True), fill=rgb(PURPLE))
        scope_lines = split_wrapped(draw, scope, font(20), 495, 2)
        yy = y + 62
        for line in scope_lines:
            draw.text((x + 20, yy), line, font=font(20), fill=rgb(TEXT))
            yy += 29
        draw.text((x + 20, y + 137), "对外资源", font=font(18, True), fill=rgb(GRAY))
        ext_lines = split_wrapped(draw, external, font(18), 430, 2)
        yy = y + 164
        for line in ext_lines:
            draw.text((x + 105, yy), line, font=font(18), fill=rgb(TEXT))
            yy += 26
        target_x = x2 if x < 650 else x
        draw.line((650, y + 108, target_x, y + 108), fill=rgb(PURPLE), width=4)

    rounded(draw, (65, 1505, 1235, 1625), WHITE, MID_GRAY, 17, 2)
    centered_text(draw, (85, 1515, 1215, 1615),
                  "所有子Agent只能通过业务系统注册的结构化Tools访问数据；不得直连数据库、持有平台主密钥或绕过确认中心执行高风险动作。",
                  20, TEXT, True, 3, 5)
    img.save(path, quality=95)


MODULE_NARRATIVES = {
    1: (
        "老板个人工作台承担全局观察、任务入口和模块跳转功能，不把选品、供应商、财务、商品上架和经营运营的全部专业操作堆叠在同一个页面。",
        "系统首先从目标任务、知识规则、确认中心、供应商、财务、商品准备、选品分析和店铺运营等模块读取已经落库的状态快照与阶段结果；聚合服务按照统一业务对象完成关联、去重和时效校验，规则程序随后识别待办、超时、风险和需要老板确认的事项。老板打开工作台后，界面展示经营摘要、任务进度、风险提醒和模块入口；当老板通过对话继续追问时，工作台只向Agent提供经过权限过滤的只读事实和证据，由Agent整理说明并返回引用来源。老板可以据此进入相应专业模块，或者创建新的任务。新的任务和工作台操作记录被写入业务系统，推送通道持续回传后续执行状态，工作台完成刷新后进入待命状态。"
    ),
    2: (
        "目标与任务管理负责把老板以自然语言表达的经营目标转化为结构化、可调度、可暂停、可恢复并且可以复盘的任务。",
        "老板通过与Agent对话的方式描述自身业务目标，Agent首先针对录入目标开展内容完整性校验，检查指标、时间、类目、预算、最低利润、优先级和风险约束是否齐全；获取必要业务信息之后，将原始自然语言整理成结构化目标数据，并提出任务拆分和依赖关系建议。老板完成目标内容、子任务和先后顺序确认后，业务系统执行数据持久化保存，n8n根据任务状态触发调度、等待、并行处理和超时提醒。任务运行期间，各业务模块持续回写执行状态和阶段证据；发生资料不足、权限错误或外部接口异常时，流程保存现场并暂停等待人工处理。任务运行结束后，推送通道向工作台回传实时结果，系统完成结果归档、执行记录和复盘信息存储，随后进入待命状态，等待接收下一项新的任务。"
    ),
    3: (
        "知识、规则与资料管理负责保存企业资料、业务规则、财务口径及其历史版本，并向所有业务模块提供能够回到原文的证据。",
        "老板上传制度、合同、报价单、产品说明、平台规则或其他资料后，文件首先进入隔离暂存区完成格式、安全和重复性检查；文档处理服务对DOCX、XLSX、PDF和图片执行文本解析、表格提取或必要的OCR处理，并保存原文件哈希和上传批次。知识规则Agent对解析内容进行分类、摘要和候选字段提取，确定性规则程序继续检查适用范围、版本、生效时间和冲突关系。老板预览原文、提取结果及冲突提示后，决定发布、退回修订或标记失效。发布结果分别写入对象存储、知识索引和规则版本库；下游模块查询时获得内容片段、来源位置和版本号。后续资料发生变更时，系统生成影响范围和复审任务，完成通知后继续等待新的资料输入。"
    ),
    4: (
        "关键事项确认中心统一承接定品、财务Gate、素材、价格、库存、补货、上架及其他可能产生经营风险的事项。",
        "业务模块形成需要人工决策的事项后，向确认中心提交结构化确认请求、证据包、计算快照、建议方案和风险标记；确认服务先校验请求来源、数据版本、权限、证据完整性和事项有效期。风险审查Agent在不改动事实的前提下压缩背景，列出支持理由、反对理由、缺失资料和可能影响。老板进入确认页面后选择通过、驳回、要求补充资料、退回重新分析或人工接管。系统把决定、意见、处理人、时间和输入版本保存为不可变决策记录，并将结果回传原业务流程。被通过的内部任务继续运行；涉及外部写操作的事项还要形成带幂等键的执行请求，经集成网关执行并回读实际状态。退回或失败事项生成补充任务，全部状态归档后确认中心继续等待下一项请求。"
    ),
    5: (
        "供应商资料管理围绕候选商品建立供应商、联系人、报价、MOQ、交期、样品、资质、质量和售后记录。",
        "老板通过人工录入、文件导入或已经授权的接口提交供应商资料后，系统先执行字段映射、格式标准化、重复供应商识别和历史档案关联；报价、起订量、交付周期和有效期等关键字段由规则程序进行完整性与时效校验。老板预览合并建议和异常字段后，确认供应商档案及本次报价版本。供应商Agent随后结合选品需求、历史报价、样品、质量事件和履约反馈完成横向比较，形成首选、备选、风险点和待补资料清单。结果连同版本化证据写入供应商数据库，并向选品、Gate1、商品准备、库存补货和品控模块提供查询接口。后续发生涨价、缺货、交期或质量变化时，系统生成新的版本和影响任务，而不会直接发起采购、付款或外部联系。"
    ),
    6: (
        "财务测算与经营判断以统一公式和已确认经营事实形成Gate1立项判断、Gate2单品复盘和Gate3店铺复盘。",
        "财务模块首先从供应商、商品价格、库存、订单、广告、物流、退款和质量模块读取已经确认的成本及经营事实，并核对业务对象、数据时间窗、公式版本、税费口径和缺失项。校验通过后，确定性计算服务使用高精度金额类型完成采购成本、平台费用、物流、广告、售后准备、库存损益、利润率、现金占用和敏感性计算，随后冻结本次输入与结果形成计算快照。财务解释Agent只读取计算快照，说明不同情景之间的差异、主要风险和缺失信息，不自行修改任何数字。老板查看计算依据和解释后，决定继续验证、放量、调整价格或预算、观察或者停止。决定回写原任务，并根据Gate结果生成商品准备、运营优化或补充数据任务；计算记录完成版本化归档后，系统等待下一次测算。"
    ),
    7: (
        "商品准备与上架辅助把已经通过定品和Gate1的商品整理为字段、素材、价格及库存完整的上架草稿。",
        "系统接收定品结论、供应商版本、Gate1结果和适用规则后，先建立商品、Offer、SKU、规格、类目属性和供应商之间的主数据关系；随后并行启动素材内容、价格促销和库存准备任务。商品准备Agent基于已授权资料生成标题、卖点、详情说明和素材草稿，业务系统同时保存素材来源与版本；价格和库存服务分别执行利润约束、价格区间、可用库存、在途库存和首批备货校验。全部结果汇总后，字段规则程序检查必填项、类目属性、素材授权、价格、库存和合规信息，生成ListingDraft及错误清单。老板审核草稿后决定通过、退回或补充资料。第一阶段由人工在平台完成发布并回填结果；只有接口权限、幂等、回读和回退经过验证后，才由集成网关执行受控发布。实际发布状态回写系统并进入店铺运营模块。"
    ),
    8: (
        "选品分析中心把经营目标、合法可用的市场信号、供应商能力、利润预估和历史经营反馈转化为可解释的候选商品决策。",
        "老板确认类目、价格带、最低利润、采购规模、物流及合规约束后，系统建立选品需求单，并通过人工导入、授权接口或内部历史数据形成候选池；候选数据先执行来源标记、字段标准化、去重、完整性检查和硬性规则筛选。通过基础条件的候选商品继续关联供应商报价、MOQ、交期、Gate1预估和历史运营反馈，由确定性评分服务形成评分快照和情景比较。选品分析Agent读取评分与原始证据，补充推荐理由、反对理由、不确定项和验证计划。老板查看候选之间的差异后，决定定品、暂缓、淘汰或要求补充资料。确认通过的商品进入供应商核验和商品准备；后续广告、库存、客服、质量及利润反馈到达时，系统建立新版本重新评估，不直接覆盖原有定品记录。"
    ),
    9: (
        "店铺运营与反馈闭环负责把订单、广告、库存、物流、客服、退款、质量和客户数据转化为经营快照、异常事件和跨模块改进任务。",
        "系统通过人工导入或已经授权的外部接口接收经营原始数据，首先记录来源系统、导入批次、业务对象和时间窗，再完成字段映射、重复数据识别、迟到数据回补、冲突标记和数据质量检查。指标服务依据确定性口径计算曝光、点击、转化、广告成本、库存周转、履约、退款、投诉、质量和复购等指标，异常规则同时识别缺货、物流超时、集中投诉和利润偏离。运营分析Agent读取这些指标和证据，解释趋势、可能原因及需要验证的假设，形成补货、内容优化、广告调整、客服或供应商处理建议。结果进入工作台和Gate2、Gate3；老板确认后创建对应任务。任务执行结果继续反馈供应商、库存、选品、商品内容和财务模块，形成下一轮经营闭环，而系统不会自动投放、退款、采购或联系客户。"
    ),
    10: (
        "高级自动化与多Agent协作层在基础业务服务稳定后，使用OpenClaw子Agent、n8n工作流和受控Tools提高跨模块任务的处理效率。",
        "老板的目标首先进入业务任务服务，系统完成身份、权限、任务编号和输入版本登记，并建立可持久化的工作流状态。OpenClaw经营主管Agent读取任务类型后选择目标任务、知识规则、选品、供应商、商品准备、运营分析、财务解释或风险审查子Agent；子Agent只能通过注册的结构化Tools访问业务API和证据，不能直连数据库。需要定时、等待、并行、外部调用或消息通知的环节由n8n按照任务状态编排，确定性规则、财务计算、权限和审计仍由业务系统完成。涉及价格、采购、付款、退款、广告预算或正式发布时，流程必须进入确认中心；获批后才由集成网关执行并回读结果。全部工具调用、模型用量、证据和异常记录回写任务，执行失败时暂停并转人工，执行完成后形成汇总结果、归档状态并回到待命状态。"
    ),
}


def build_figures():
    figures = {}
    figures["component"] = PREVIOUS_FIGURE_DIR / "02_OpenClaw_n8n_职责.png"
    agent_map = ASSET_DIR / "02_OpenClaw子Agent划分.png"
    draw_agent_map(agent_map)
    figures["agent_map"] = agent_map
    figures["development"] = PROJECT_FIGURE_DIR / "02_功能模块建设顺序竖版图.png"
    for module in source.MODULES:
        figures[f"module_{module['id']}"] = PREVIOUS_FIGURE_DIR / f"{module['id'] + 3:02d}_模块{module['id']}_{module['name']}.png"
    return figures


def set_run(run, size=None, bold=None, color=None, italic=None):
    run.font.name = "Calibri"
    run._element.get_or_add_rPr().rFonts.set(qn("w:ascii"), "Calibri")
    run._element.get_or_add_rPr().rFonts.set(qn("w:hAnsi"), "Calibri")
    run._element.get_or_add_rPr().rFonts.set(qn("w:eastAsia"), "Microsoft YaHei")
    if size is not None:
        run.font.size = Pt(size)
    if bold is not None:
        run.bold = bold
    if italic is not None:
        run.italic = italic
    if color:
        run.font.color.rgb = RGBColor(*rgb(color))


def add_page_number(paragraph):
    run = paragraph.add_run()
    fld1 = OxmlElement("w:fldChar")
    fld1.set(qn("w:fldCharType"), "begin")
    instr = OxmlElement("w:instrText")
    instr.set(qn("xml:space"), "preserve")
    instr.text = " PAGE "
    fld2 = OxmlElement("w:fldChar")
    fld2.set(qn("w:fldCharType"), "end")
    run._r.extend([fld1, instr, fld2])
    set_run(run, 8.5, color=GRAY)


def configure_document(doc):
    section = doc.sections[0]
    section.page_width = Inches(8.5)
    section.page_height = Inches(11)
    section.top_margin = Inches(1.0)
    section.bottom_margin = Inches(1.0)
    section.left_margin = Inches(1.0)
    section.right_margin = Inches(1.0)
    section.header_distance = Inches(0.492)
    section.footer_distance = Inches(0.492)

    hp = section.header.paragraphs[0]
    hp.text = "1688电商智能经营协同系统  |  技术选型与功能数据流方案"
    hp.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    hp.paragraph_format.space_after = Pt(0)
    for r in hp.runs:
        set_run(r, 8, color=GRAY)
    fp = section.footer.paragraphs[0]
    fp.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    r = fp.add_run("第 ")
    set_run(r, 8.5, color=GRAY)
    add_page_number(fp)
    r = fp.add_run(" 页")
    set_run(r, 8.5, color=GRAY)

    styles = doc.styles
    normal = styles["Normal"]
    normal.font.name = "Calibri"
    normal._element.rPr.rFonts.set(qn("w:ascii"), "Calibri")
    normal._element.rPr.rFonts.set(qn("w:hAnsi"), "Calibri")
    normal._element.rPr.rFonts.set(qn("w:eastAsia"), "Microsoft YaHei")
    normal.font.size = Pt(11)
    normal.font.color.rgb = RGBColor(*rgb(TEXT))
    normal.paragraph_format.alignment = WD_ALIGN_PARAGRAPH.LEFT
    normal.paragraph_format.space_before = Pt(0)
    normal.paragraph_format.space_after = Pt(6)
    normal.paragraph_format.line_spacing = 1.10
    normal.paragraph_format.widow_control = True

    values = {
        "Heading 1": (16, BLUE, 16, 8),
        "Heading 2": (13, BLUE, 12, 6),
        "Heading 3": (12, "1F4D78", 8, 4),
    }
    for name, (size, color, before, after) in values.items():
        st = styles[name]
        st.font.name = "Calibri"
        st._element.rPr.rFonts.set(qn("w:ascii"), "Calibri")
        st._element.rPr.rFonts.set(qn("w:hAnsi"), "Calibri")
        st._element.rPr.rFonts.set(qn("w:eastAsia"), "Microsoft YaHei")
        st.font.size = Pt(size)
        st.font.bold = True
        st.font.color.rgb = RGBColor(*rgb(color))
        st.paragraph_format.space_before = Pt(before)
        st.paragraph_format.space_after = Pt(after)
        st.paragraph_format.keep_with_next = True


def heading(doc, text, level):
    p = doc.add_heading(text, level=level)
    p.paragraph_format.keep_with_next = True
    return p


def body(doc, text, lead=None, italic=False):
    p = doc.add_paragraph()
    if lead:
        r = p.add_run(lead)
        set_run(r, 11, True, NAVY)
    r = p.add_run(text)
    set_run(r, 11, color=TEXT, italic=italic)
    return p


def add_masthead(doc):
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(10)
    p.paragraph_format.space_after = Pt(4)
    r = p.add_run("技术选型与功能数据流方案")
    set_run(r, 23, True, NAVY)
    p = doc.add_paragraph()
    p.paragraph_format.space_after = Pt(14)
    r = p.add_run("1688电商智能经营协同系统｜老板单人工作台版")
    set_run(r, 14, color=GRAY)
    for label, value in [
        ("方案依据", SOURCE_DOC),
        ("修订日期", "2026年8月23日"),
        ("文档状态", "项目技术规划稿，外部接口及自动化能力以实际授权和验证结果为准"),
    ]:
        p = doc.add_paragraph()
        p.paragraph_format.space_after = Pt(2)
        r = p.add_run(f"{label}：")
        set_run(r, 10.5, True, TEXT)
        r = p.add_run(value)
        set_run(r, 10.5, color=TEXT)
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(8)
    p.paragraph_format.space_after = Pt(12)
    pPr = p._p.get_or_add_pPr()
    pBdr = OxmlElement("w:pBdr")
    bottom = OxmlElement("w:bottom")
    bottom.set(qn("w:val"), "single")
    bottom.set(qn("w:sz"), "10")
    bottom.set(qn("w:space"), "4")
    bottom.set(qn("w:color"), BLUE)
    pBdr.append(bottom)
    pPr.append(pBdr)


def set_cell_shading(cell, fill):
    tcPr = cell._tc.get_or_add_tcPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:fill"), fill)
    tcPr.append(shd)


def set_cell_margins(cell, top=80, bottom=80, start=120, end=120):
    tcPr = cell._tc.get_or_add_tcPr()
    tcMar = tcPr.first_child_found_in("w:tcMar")
    if tcMar is None:
        tcMar = OxmlElement("w:tcMar")
        tcPr.append(tcMar)
    for side, value in (("top", top), ("bottom", bottom), ("start", start), ("end", end)):
        node = OxmlElement(f"w:{side}")
        node.set(qn("w:w"), str(value))
        node.set(qn("w:type"), "dxa")
        tcMar.append(node)


def set_table_geometry(table, widths_dxa):
    tblPr = table._tbl.tblPr
    tblW = tblPr.first_child_found_in("w:tblW")
    if tblW is None:
        tblW = OxmlElement("w:tblW")
        tblPr.append(tblW)
    tblW.set(qn("w:w"), str(sum(widths_dxa)))
    tblW.set(qn("w:type"), "dxa")
    tblInd = OxmlElement("w:tblInd")
    tblInd.set(qn("w:w"), "120")
    tblInd.set(qn("w:type"), "dxa")
    tblPr.append(tblInd)
    layout = OxmlElement("w:tblLayout")
    layout.set(qn("w:type"), "fixed")
    tblPr.append(layout)
    grid = table._tbl.tblGrid
    for child in list(grid):
        grid.remove(child)
    for width in widths_dxa:
        col = OxmlElement("w:gridCol")
        col.set(qn("w:w"), str(width))
        grid.append(col)
    for row in table.rows:
        for cell, width in zip(row.cells, widths_dxa):
            tcPr = cell._tc.get_or_add_tcPr()
            tcW = tcPr.first_child_found_in("w:tcW")
            if tcW is None:
                tcW = OxmlElement("w:tcW")
                tcPr.append(tcW)
            tcW.set(qn("w:w"), str(width))
            tcW.set(qn("w:type"), "dxa")


def set_table_borders(table):
    tblPr = table._tbl.tblPr
    borders = OxmlElement("w:tblBorders")
    for edge in ("top", "left", "bottom", "right", "insideH", "insideV"):
        el = OxmlElement(f"w:{edge}")
        el.set(qn("w:val"), "single")
        el.set(qn("w:sz"), "5")
        el.set(qn("w:color"), "CFD6DF")
        borders.append(el)
    tblPr.append(borders)


def repeat_header(row):
    trPr = row._tr.get_or_add_trPr()
    header = OxmlElement("w:tblHeader")
    header.set(qn("w:val"), "true")
    trPr.append(header)


def prevent_split(row):
    trPr = row._tr.get_or_add_trPr()
    trPr.append(OxmlElement("w:cantSplit"))


def add_baseline_table(doc):
    headers = ["类别", "推荐技术", "选择理由", "使用边界"]
    rows = [
        ("产品外壳", "二选一：Electron桌面客户端；或浏览器SaaS", "Vue界面可以复用，最终交付形式在开发启动前确定", "首期只落地一种形态，避免同时维护两套发布链路"),
        ("前端", "Vue 3、TypeScript、Vite、Pinia、Vue Router", "适合工作台、列表、详情、任务状态和模块化业务页面", "不直接访问数据库，不保存外部平台主密钥"),
        ("前端UI", "Element Plus、ECharts、统一设计Token", "满足表单、表格、抽屉、确认和经营图表需求", "组件库负责基础控件，业务页面仍需按产品设计定制"),
        ("Electron模式", "Electron安全壳、自动更新、系统托盘、受限IPC", "将同一Vue前端封装为桌面程序并提供本地能力", "关闭Node直通页面；本地文件与系统调用必须走白名单IPC"),
        ("SaaS模式", "Nginx或云负载均衡、TLS、浏览器访问", "集中部署、升级和备份，用户本地无需安装", "必须配置身份认证、访问控制、日志和公网防护"),
        ("业务后端", "Java 21 LTS、Spring Boot 3.x模块化单体", "统一承载任务、商品、供应商、财务、确认和审计", "第一阶段不拆微服务；Agent与n8n不能替代业务核心"),
        ("数据访问", "MyBatis或MyBatis-Plus、Flyway", "支持经营查询、批量导入和数据库结构版本管理", "SQL及迁移脚本进入代码审查，禁止运行时任意改表"),
        ("接口协议", "REST/JSON、OpenAPI 3、SSE", "用于模块API、工具调用和任务进度推送", "WebSocket仅在真实双向实时需求出现后引入"),
        ("主数据库", "PostgreSQL稳定版本", "保存业务事实、任务状态、公式版本、确认和审计", "大文件不写入数据库；Redis不能作为唯一事实来源"),
        ("文件与素材", "S3兼容对象存储：云OSS或MinIO", "保存原文件、图片、视频、报告和证据版本", "数据库只保存元数据、哈希、权限和对象地址"),
        ("缓存与队列", "Redis 7，按负载启用", "用于缓存、锁、短队列和n8n队列模式", "低并发PoC可以暂缓；所有数据必须可重建"),
        ("流程编排", "n8n自托管", "处理定时、Webhook、等待、并行、通知、重试和外围集成", "不保存业务主数据，不维护财务公式，不绕过确认"),
        ("Agent运行", "OpenClaw主管Agent与若干子Agent", "完成目标理解、能力路由、证据检索、比较和结果汇总", "只能调用受控Tools；不得直连数据库或自由执行外部写操作"),
        ("模型接入", "统一Model Adapter，对接通义、DeepSeek、OpenAI等", "统一结构化输出、模型路由、降级、用量和费用记录", "金额、库存、权限和最终动作由确定性程序与人工负责"),
        ("文档处理", "Python、FastAPI文档Worker", "处理DOCX、XLSX、PDF解析、OCR适配和批处理", "只作为处理服务，不承担业务主状态"),
        ("外部集成", "Integration Gateway、官方API、文件导入", "统一签名、Token刷新、限流、幂等、字段映射和回读", "1688等平台优先使用官方授权；禁止绕过验证码或风控"),
        ("部署与监控", "Docker Compose、OpenTelemetry、Prometheus/Grafana或云监控", "统一部署并关联任务、Agent、工具、外部调用和费用日志", "生产环境按负载拆Worker；监控不能记录明文密钥和敏感正文"),
    ]
    widths = [1180, 2450, 2830, 2900]
    table = doc.add_table(rows=1, cols=4)
    table.alignment = WD_TABLE_ALIGNMENT.LEFT
    table.autofit = False
    for i, header in enumerate(headers):
        cell = table.rows[0].cells[i]
        set_cell_shading(cell, LIGHT_GRAY)
        set_cell_margins(cell)
        cell.vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.CENTER
        p = cell.paragraphs[0]
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p.paragraph_format.space_after = Pt(0)
        r = p.add_run(header)
        set_run(r, 9, True, NAVY)
    repeat_header(table.rows[0])
    for row_data in rows:
        row = table.add_row()
        prevent_split(row)
        for i, value in enumerate(row_data):
            cell = row.cells[i]
            set_cell_margins(cell)
            cell.vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.CENTER
            p = cell.paragraphs[0]
            p.paragraph_format.space_after = Pt(0)
            p.paragraph_format.line_spacing = 1.08
            if i == 0:
                p.alignment = WD_ALIGN_PARAGRAPH.CENTER
            r = p.add_run(value)
            set_run(r, 8.1, i == 0, TEXT)
    set_table_geometry(table, widths)
    set_table_borders(table)


def add_picture(doc, path, caption):
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_before = Pt(5)
    p.paragraph_format.space_after = Pt(0)
    p.paragraph_format.keep_with_next = True
    with Image.open(path) as image:
        picture_width = 6.45 if image.width > image.height else 5.1
    shape = p.add_run().add_picture(str(path), width=Inches(picture_width))
    shape._inline.docPr.set("descr", caption)
    cp = doc.add_paragraph()
    cp.alignment = WD_ALIGN_PARAGRAPH.CENTER
    cp.paragraph_format.space_before = Pt(3)
    cp.paragraph_format.space_after = Pt(7)
    r = cp.add_run(caption)
    set_run(r, 9, color=GRAY)


def add_matrix_table(doc, headers, rows, widths, font_size=8.2, first_col_bold=True):
    table = doc.add_table(rows=1, cols=len(headers))
    table.alignment = WD_TABLE_ALIGNMENT.LEFT
    table.autofit = False
    for i, header in enumerate(headers):
        cell = table.rows[0].cells[i]
        set_cell_shading(cell, "E8EEF5")
        set_cell_margins(cell, top=90, bottom=90, start=100, end=100)
        cell.vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.CENTER
        p = cell.paragraphs[0]
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p.paragraph_format.space_after = Pt(0)
        r = p.add_run(header)
        set_run(r, 8.7, True, NAVY)
    repeat_header(table.rows[0])
    for row_index, row_data in enumerate(rows):
        row = table.add_row()
        prevent_split(row)
        for i, value in enumerate(row_data):
            cell = row.cells[i]
            if row_index % 2 == 1:
                set_cell_shading(cell, "F8FAFC")
            set_cell_margins(cell, top=82, bottom=82, start=100, end=100)
            cell.vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.CENTER
            p = cell.paragraphs[0]
            p.paragraph_format.space_after = Pt(0)
            p.paragraph_format.line_spacing = 1.08
            if i == 0:
                p.alignment = WD_ALIGN_PARAGRAPH.CENTER
            r = p.add_run(str(value))
            set_run(r, font_size, first_col_bold and i == 0, TEXT)
    set_table_geometry(table, widths)
    set_table_borders(table)
    spacer = doc.add_paragraph()
    spacer.paragraph_format.space_after = Pt(0)
    return table


def add_agent_table(doc):
    rows = [
        ("经营主管Agent", "任务路由与结果汇总", "判断任务类型和风险；选择子Agent；合并结果；触发确认与人工接管", "任务API、n8n、确认中心、消息推送", "不做专业计算；不执行外部写操作"),
        ("目标任务Agent", "目标补齐与任务结构化", "提取指标、期限、预算和约束；生成子任务、依赖及里程碑草稿", "任务模板、任务API、n8n调度、历史任务", "不决定真实目标、预算和优先级"),
        ("知识规则Agent", "资料检索与规则引用", "分类摘要；定位原文；返回来源、版本及适用范围；提示规则冲突", "文档解析、对象存储、知识检索、规则API", "不发布规则；不修改原始资料"),
        ("选品分析Agent", "候选比较与验证计划", "读取约束、评分、供应商和Gate1；形成正反理由、不确定项和验证步骤", "选品API、供应商API、Gate1、授权市场数据", "不自动定品；不使用未授权数据"),
        ("供应商Agent", "供应商、报价与履约风险比较", "比较报价版本、MOQ、交期、样品、资质、质量和售后记录", "供应商API、ERP/PIM、文件导入、质量记录", "不采购、不付款、不直接联系外部"),
        ("商品准备Agent", "商品内容与上架草稿", "生成标题、卖点和素材草稿；检查来源、字段和待补项；汇总价格库存状态", "商品/SKU API、PIM、素材库、多模态模型、平台草稿接口", "不发布、不改价、不下架"),
        ("运营分析Agent", "经营数据解释与行动建议", "分析订单、广告、库存、物流、客服、退款和质量；形成改进任务", "ERP、店铺、广告、库存、客服、Gate2/3", "不投放、不退款、不补货、不联系客户"),
        ("财务解释Agent", "Gate结果与情景差异解释", "读取计算快照、成本项和公式版本；解释利润、现金和敏感性差异", "财务计算API、规则API、经营事实只读接口", "不自行计算、猜测或修改金额"),
        ("风险审查Agent", "证据、反例、权限与异常复核", "检查来源、版本、冲突、遗漏和工具权限；提出补充材料或人工接管", "确认中心、证据查询、审计日志、监控告警", "不替代老板确认；不执行副作用动作"),
    ]
    add_matrix_table(
        doc,
        ["子Agent", "业务边界", "核心工作范围", "可对接资源与接口", "明确禁止"],
        rows,
        [1320, 1650, 2530, 2220, 1640],
        font_size=7.8,
    )


def add_development_stage_table(doc):
    rows = [
        ("阶段1\n单人基础与安全底座", "模块01-04：老板个人工作台、目标与任务、知识规则、关键事项确认；同时完成账号、安全、审计、导入和基础数据模型", "老板能够在一个入口中查看、记录、查询、确认并追踪任务；规则与资料能够版本化；高风险事项不能绕过确认", "工作台与四个模块可用；任务状态、证据和决定可追溯；备份、安全和异常暂停机制可验证", "核心对象与权限稳定，关键流程可以暂停、恢复和归档"),
        ("阶段2\n确定性业务辅助", "模块05-07：供应商资料、财务Gate1/2/3、商品与SKU、素材、价格、库存及上架草稿", "系统可以使用结构化资料、固定公式和检查清单完成供应商比较、利润测算、商品准备和人工上架辅助", "供应商与报价版本可追溯；同一输入可以复算相同财务结果；ListingDraft及错误清单完整", "数据口径和公式稳定，确认链路完整，人工执行结果能够回填"),
        ("阶段3\n综合分析与反馈", "模块08-09：选品候选池、评分与验证计划；订单、广告、库存、客服、质量和利润反馈；Gate2/3复盘", "把市场、供应、利润和经营数据组合起来，形成可解释的选品判断、运营异常、改进建议和反馈任务", "使用真实样例跑通从选品到经营复盘的一轮闭环；数据质量问题、指标口径和反馈去向清晰", "稳定取得所需数据，跨模块对象可以关联，反馈任务可以闭环追踪"),
        ("阶段4\n高级自动化与多Agent协作", "OpenClaw主管与子Agent、n8n跨模块编排、模型路由、工具白名单、异常恢复，以及经验证的外部写入", "在既有业务系统上实现自动拆解任务、跨模块调度、等待确认、失败暂停、恢复执行和反馈触发下一轮任务", "Agent调用、Token、工具、确认和外部响应全程可审计；获批动作具备幂等、回读和人工接管", "只有官方授权、权限校验、幂等、回读和回退均通过验证的动作才允许自动化"),
    ]
    add_matrix_table(
        doc,
        ["阶段", "主要建设范围", "本阶段完成内容", "阶段交付成果", "进入下一阶段条件"],
        rows,
        [1250, 2200, 2350, 2060, 1500],
        font_size=7.8,
    )


def build_document(figures):
    doc = Document()
    configure_document(doc)
    add_masthead(doc)

    heading(doc, "一、总体架构与边界", 1)
    heading(doc, "1. 产品形态", 2)
    body(doc, "本产品规划两种可用产品形态，项目正式启动时从中选择一种落地，不在首期同时建设两套交付体系。两种形态共用业务模块、接口定义、流程规则和Agent能力边界，差异主要集中在客户端交付、部署位置、升级方式、数据保存和运维责任。")
    body(doc, "第一种形态为Electron桌面端项目程序。系统以可安装桌面客户端的形式交付，Vue业务界面封装在Electron安全壳内，使用者从本地桌面启动应用。根据最终部署决定，业务后端、n8n、OpenClaw和数据库可以随本地服务包部署，也可以连接企业内网服务；模型和1688等第三方能力仍需通过网络访问正式授权接口。桌面端需要额外处理安装包签名、自动更新、本地文件权限、受限IPC、日志位置和卸载后的数据保留。")
    body(doc, "第二种形态为SaaS服务器部署模式。前端、业务后端、n8n、OpenClaw、数据库和对象存储统一部署在服务端或云环境，使用者在本地浏览器中通过域名访问。该模式便于集中升级、备份、监控和资源扩容，但需要完整建设用户认证、TLS、公网或企业网络防护、服务器运维、日志审计和持续备份。")
    body(doc, "最终选择需要在开发启动前确认，因为它会直接决定安装发布、网络拓扑、数据库位置、文件访问、密钥保存、自动更新和运维方案。前端采用Web技术开发可以最大限度复用界面，但Electron程序和SaaS网站仍应分别完成安全、部署与验收设计。")

    heading(doc, "2. 配图版式规范", 2)
    body(doc, "本文档继续废弃原有整体架构示意图。内部组件职责图以及十个功能模块的业务流程图恢复沿用上一版图稿，不再重新绘制；OpenClaw内部子Agent划分图保留本次新增版本；开发阶段安排使用项目方案中原有的“功能模块与建议建设顺序”图。所有图片均以正文内嵌方式放置在对应说明之后，不使用浮动环绕或跨页拼接。")

    heading(doc, "二、完整技术选型", 1)
    heading(doc, "1. 推荐基线", 2)
    add_baseline_table(doc)

    heading(doc, "三、内部组件详细分工：OpenClaw、n8n、业务系统三者职责关系", 1)
    heading(doc, "1. 整套业务的完整流转链路", 2)
    body(doc, "整套业务首先从输入接收开始。输入可以来自老板与系统的对话、表单提交、Excel或PDF文件上传、计划任务、n8n Webhook，也可以来自已经取得正式授权的1688、ERP、PIM、店铺、广告、客服或消息系统接口。业务系统作为唯一正式入口，先完成身份与权限校验，为本次请求分配task_id，记录来源、时间、原始内容和数据版本，并对字段格式、附件安全、重复请求和缺失信息进行检查。无法通过校验的输入不会继续进入Agent，而是形成补充信息或人工处理任务。")
    body(doc, "输入满足基本条件后，业务系统将结构化任务交给OpenClaw经营主管Agent。主管Agent不直接处理全部专业工作，而是根据任务类型、业务对象、风险等级和所需证据选择一个或多个子Agent。子Agent通过业务系统提供的只读或受限Tools读取知识规则、商品、供应商、财务计算快照和运营数据，形成结构化分析、草稿或下一步执行计划。所有模型输出都要经过JSON Schema、字段类型、来源引用和业务规则校验，不能直接写入正式业务表。")
    body(doc, "需要定时触发、并行处理、等待人工确认、访问外部接口、发送消息或执行失败重试的步骤，由n8n按照业务系统保存的任务状态进行编排。n8n只负责流程推进和连接，不承担商品、订单、成本、利润或审批的权威存储。每个n8n节点通过内部API调用业务服务或集成网关，执行结果立即回写task_id对应的工作流状态；发生重复消息时使用幂等键识别，发生超时、限流、登录失效、验证码或权限异常时保存现场并暂停。")
    body(doc, "当流程涉及金额、利润、库存、公式、权限和状态判断时，由业务系统内的确定性规则及计算服务完成；当流程涉及定品、价格、采购、付款、退款、广告预算、补货或正式发布时，业务系统生成确认请求并等待老板决定。确认通过后，集成网关才携带受控凭据调用外部系统，执行签名、Token刷新、限流、幂等和字段映射，并在操作完成后重新读取外部状态进行结果回读。回读结果与请求不一致时，流程标记失败并停止后续动作。")
    body(doc, "全部步骤完成后，业务系统把输入、证据、模型版本、工具调用、计算快照、人工决定、外部响应和最终结果统一归档。OpenClaw主管Agent基于已经落库的结果生成面向老板的最终说明，推送服务将结果发送到桌面端或SaaS界面，并同步必要的消息提醒。任务状态被更新为已完成或已人工终止，工作流释放临时资源，系统返回待命状态并等待下一项输入。")
    add_picture(doc, figures["component"], "图1  OpenClaw、n8n与业务系统的职责关系（沿用上一版图稿）")

    heading(doc, "2. 业务系统职责", 2)
    body(doc, "业务系统是整套项目的确定性核心和事实来源。它负责身份、权限、任务编号、业务对象、状态机、版本、审计、确认、导入、规则发布、金额计算、数据质量和外部动作放行。商品、供应商、成本、库存、订单、Gate结果和人工决定必须先经过业务系统校验并持久化，OpenClaw和n8n只能通过正式API读取或提交草稿。业务系统还负责把每次调用关联到task_id，保证任务能够暂停、恢复、重放、追责，并在外部动作完成后保存回读结果。")

    heading(doc, "3. n8n职责", 2)
    body(doc, "n8n承担事件驱动和外围流程编排。它接收业务系统或授权外部系统发送的Webhook，执行定时任务、顺序步骤、并行分支、等待节点、超时提醒、失败重试和消息通知；当某一步需要OpenClaw分析、业务规则计算、人工确认或外部平台调用时，n8n通过内部API发起请求并等待业务系统返回状态。n8n工作流需要控制节点规模，将可测试的业务逻辑保留在后端服务内。执行数据可以用于排障，但不能成为唯一任务记录；n8n重启后仍应从业务数据库恢复权威状态。")

    heading(doc, "4. OpenClaw内部子Agent划分", 2)
    body(doc, "OpenClaw内部采用“经营主管Agent负责路由与汇总，专业子Agent负责限定业务能力”的结构。子Agent划分是逻辑职责和权限边界，第一阶段可以在同一OpenClaw运行环境中以独立Skills、工具白名单和上下文隔离实现；只有当权限、并发、成本或独立审查确有需要时，再拆成独立运行实例。")
    add_picture(doc, figures["agent_map"], "图2  OpenClaw经营主管Agent与八个专业子Agent的竖向职责关系")
    body(doc, "下表从业务边界、核心工作、可对接资源和禁止动作四个角度明确每个子Agent的职责，使后续工具权限、提示词、测试样例和审计规则能够按同一边界实施。")
    add_agent_table(doc)

    heading(doc, "四、前期资源准备", 1)
    heading(doc, "1. 服务器准备", 2)
    body(doc, "如果选择Electron桌面端，应准备Windows安装与签名环境、版本更新服务器或企业内部分发渠道，并明确业务服务是随客户端在本机运行，还是部署在企业内网服务器。完整本地运行需要同时解决Java运行时、PostgreSQL、n8n、OpenClaw、对象存储和日志的安装、启动、升级与备份；如果桌面客户端连接内网服务，则仍需要后端服务器和网络访问策略。")
    body(doc, "如果选择SaaS模式，PoC可先使用一台Linux云服务器，4核8GB可以起步，4核16GB更适合同时运行Spring Boot、n8n、OpenClaw及文档Worker；模型通过API调用时不需要GPU。服务器应配置100至200GB SSD、域名、TLS证书、反向代理、最小安全组、数据库和对象存储备份。进入稳定运行阶段后，应根据实际负载拆分应用进程、n8n Worker和Agent Worker，并优先使用托管PostgreSQL、对象存储和受控Redis。")

    heading(doc, "2. 账号准备", 2)
    body(doc, "项目需要提前准备开发、测试和生产三套隔离环境及独立凭据。外部业务方面，需要取得1688开放平台账号、应用和测试授权，核对允许访问的API、字段、调用额度、费用、事件推送、写操作和回读能力；同时收集ERP、PIM、广告、客服、物流和消息系统的品牌、版本、接口文档、测试账号与数据字典。不能获得接口授权的系统，应先确定标准Excel、CSV、PDF或人工录入模板。")
    body(doc, "模型方面，需要准备主模型和备用模型的API项目及账单查看权限，密钥不得使用个人聊天订阅替代。消息提醒方面，应准备企业微信、钉钉、邮件或其他实际渠道的测试应用。业务方还需要提供脱敏测试数据、真实财务公式、Gate阈值、确认责任人、数据保留要求和外部数据授权证明。")

    heading(doc, "3. 安全配置", 2)
    body(doc, "所有服务器和服务之间优先使用私网通信，对外只开放必要的HTTPS入口。外部平台Token、模型Key、数据库密码和对象存储凭据统一保存在Secrets Manager、KMS或受控环境变量中，禁止写入代码、n8n节点文本、Agent提示词和普通日志。每个OpenClaw子Agent配置独立工具白名单和最小权限，关闭不需要的命令执行、任意文件写入和浏览器访问能力；Tools通过业务API工作，不向Agent暴露数据库账号。")
    body(doc, "高风险动作必须同时通过业务规则、权限、数据版本、幂等和老板确认。系统保留登录、数据导入、规则发布、Agent运行、工具调用、人工决定、外部响应和结果回读日志，并对其中的个人信息、供应商联系人、客户数据和密钥内容进行脱敏。数据库、对象存储和任务状态需要每日备份，并定期完成实际恢复演练。出现验证码、登录风控、权限错误或来源未授权时，流程必须暂停，不得通过自动化手段绕过。")

    heading(doc, "4. Token与密钥准备", 2)
    body(doc, "模型路由按照任务风险和复杂度分层。金额、利润、库存、权限和字段校验不使用模型，由代码和规则完成；提取、分类和短摘要使用低成本模型；选品、供应商和运营诊断使用平衡型模型；重要跨模块报告或独立复核使用高能力模型；图片和PDF任务只选择经过实际样本验证的多模态模型。只读分析允许在供应商不可用时切换备用模型，高风险动作发生任何模型或结构化校验异常时必须停止。")
    body(doc, "月度Token储备需要通过真实试跑测量，而不是只按模型单价估算。系统按task_id记录模型、输入Token、输出Token、缓存命中、工具调用、重试、时延和费用，再用各类任务月次数乘以平均调用成本形成预算。首期账户余额建议覆盖实测月均成本的1.3至1.5倍，并额外保留3至7个高峰日额度和备用模型供应商。预算达到50%时提示，达到80%时预警，达到100%时停止非关键模型任务。开发、测试和生产使用不同项目及Key，所有密钥定期轮换，模型版本或别名升级前必须使用固定样本回归验证。")

    heading(doc, "五、开发阶段安排", 1)
    body(doc, "开发顺序按照“先建立单人可用和安全底座，再建设确定性业务能力，随后形成综合分析与反馈，最后启用高级自动化和多Agent协作”的原则推进。阶段划分不是简单按页面数量分批，而是要求每一阶段先形成可以独立验证的业务闭环，再进入下一阶段。")
    add_picture(doc, figures["development"], "图3  功能模块与建议建设顺序（沿用项目方案上一版图稿）")
    heading(doc, "1. 各阶段建设内容与完成成果", 2)
    add_development_stage_table(doc)
    body(doc, "阶段1完成后，老板应能通过系统完成查看、记录、查询、确认和追踪；阶段2完成后，供应商、财务和商品准备能够依靠结构化资料与固定规则形成可复算草稿；阶段3完成后，选品与经营反馈能够使用同一批业务对象形成闭环；阶段4完成后，OpenClaw与n8n才可以在受控权限、人工确认、失败暂停和结果回读的前提下承担跨模块自动化。")

    heading(doc, "六、各功能模块及对应完整业务数据流", 1)
    body(doc, "以下每个模块均按照输入接收、结构化处理、规则或Agent分析、人工确认、状态保存、结果输出和下一环节连接的顺序描述。所有跨模块数据通过业务API和task_id传递，图中外部资源及平台接口均为计划连接，不代表已经取得实际授权。")
    figure_no = 4
    for module in source.MODULES:
        doc.add_page_break()
        heading(doc, f"{module['id']}. {module['name']}", 2)
        intro, flow = MODULE_NARRATIVES[module["id"]]
        body(doc, intro, lead="模块职责：")
        body(doc, flow, lead="业务流转：")
        add_picture(doc, figures[f"module_{module['id']}"], f"图{figure_no}  {module['name']}完整业务数据流（沿用上一版图稿）")
        figure_no += 1

    doc.core_properties.title = "1688电商智能经营协同系统—技术选型与功能数据流方案"
    doc.core_properties.subject = "产品形态、技术选型、组件职责、资源准备、开发阶段与十个功能模块业务数据流"
    doc.core_properties.keywords = "1688, 电商, OpenClaw, n8n, Agent, 技术选型, 数据流"
    doc.core_properties.comments = "恢复上一版业务流程图，保留新版子Agent图，新增子Agent表格和开发阶段安排；不代表外部接口已授权或能力已联调"
    doc.save(OUTPUT)


def main():
    figures = build_figures()
    build_document(figures)
    print(OUTPUT)


if __name__ == "__main__":
    main()
