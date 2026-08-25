from pathlib import Path
from zipfile import ZipFile

from docx import Document
from docx.oxml.ns import qn


path = Path(r"C:\Users\fo9c\Documents\ChatGPT\实际工作\1688智能经营中台_研究内容与分级交付方案_精修美化版.docx")
doc = Document(path)

print("STRUCTURAL_QA")
print("zip_test", ZipFile(path).testzip())
print("page_breaks", sum('w:type="page"' in paragraph._p.xml for paragraph in doc.paragraphs))
print(
    "oversize_images",
    [
        (index + 1, round(shape.width.inches, 2), round(shape.height.inches, 2))
        for index, shape in enumerate(doc.inline_shapes)
        if shape.width.inches > 6.5 or shape.height.inches > 9
    ],
)

for index, table in enumerate(doc.tables, 1):
    table_width = table._tbl.tblPr.find(qn("w:tblW"))
    table_indent = table._tbl.tblPr.find(qn("w:tblInd"))
    grid = [int(node.get(qn("w:w"))) for node in table._tbl.tblGrid]
    bad_rows = []
    for row_index, row in enumerate(table.rows):
        widths = [
            int(cell._tc.get_or_add_tcPr().find(qn("w:tcW")).get(qn("w:w")))
            for cell in row.cells
        ]
        if widths != grid:
            bad_rows.append(row_index)
    print(
        "table",
        index,
        "tblW",
        table_width.get(qn("w:w")),
        "tblInd",
        table_indent.get(qn("w:w")),
        "grid",
        grid,
        "bad_rows",
        bad_rows,
    )

level_blocks = []
for paragraph in doc.paragraphs:
    if paragraph.text.startswith(("（一）Level 0", "（二）Level 1", "（三）Level 2")):
        shading = paragraph._p.pPr.find(qn("w:shd"))
        border = paragraph._p.pPr.find(qn("w:pBdr"))
        level_blocks.append((paragraph.text, shading.get(qn("w:fill")), border is not None))
print("level_blocks", level_blocks)
