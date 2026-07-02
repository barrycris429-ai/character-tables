from __future__ import annotations

import json
import math
import re
from pathlib import Path

import openpyxl


SOURCE = Path(r"C:\Users\18198\Desktop\Lin\uulm\physicalchem4\Character Tables.xlsx")
OUT_JSON = Path("character_tables_data.json")
OUT_JS = Path("data.js")


def clean(value):
    if value is None:
        return None
    if isinstance(value, float):
        if abs(value - round(value)) < 1e-10:
            return int(round(value))
        return round(value, 10)
    if isinstance(value, str):
        return (
            value.replace("\u00d7", "x")
            .replace("\u00bd", "1/2")
            .replace("...", "...")
            .strip()
        )
    return value


def normalize_display(value):
    value = clean(value)
    if not isinstance(value, str):
        return value
    text = value
    text = re.sub(r"([CS])(\d+)(\d)\b", r"\1\2^\3", text)
    text = re.sub(r"([xyz])2\b", r"\1^2", text)
    text = text.replace("x2", "x^2").replace("y2", "y^2").replace("z2", "z^2")
    return text


def normalize_class_label(value, multiplicity):
    label = normalize_display(value)
    if isinstance(label, str) and is_number(multiplicity) and multiplicity != 1:
        label = re.sub(rf"^{int(multiplicity)}(?=[A-Za-zσ])", "", label)
    return label


def normalize_formula(expr: str):
    if not isinstance(expr, str):
        return clean(expr)
    if not expr.startswith("="):
        return clean(expr)
    text = expr[1:].upper()
    text = text.replace("PI()", f"{math.pi}")
    text = text.replace("RADIANS(", "(math.pi/180)*(")
    text = text.replace("COS", "math.cos")
    text = text.replace("SIN", "math.sin")
    text = text.replace("SQRT", "math.sqrt")
    try:
        return round(float(eval(text, {"__builtins__": {}}, {"math": math})), 10)
    except Exception:
        return clean(expr)


def is_number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool)


def safe_id(name: str):
    return re.sub(r"[^A-Za-z0-9]+", "_", name).strip("_").lower()


def table_header_row(ws, sheet_name: str):
    for r in range(1, min(ws.max_row, 8) + 1):
        value = clean(ws.cell(r, 3).value)
        if value and (str(value) == sheet_name or sheet_name in str(value) or str(value) in sheet_name):
            return r
    return 4


def has_linear_token(text):
    return bool(re.search(r"(^|[^A-Za-z])(x|y|z)([^A-Za-z0-9]|$)", str(text)))


def has_rotation_token(text):
    return bool(re.search(r"\bR[xyz]\b", str(text)))


def has_quadratic_token(text):
    text = str(text)
    return any(token in text for token in ["x2", "y2", "z2", "x^2", "y^2", "z^2", "xy", "xz", "yz"])


def parse_workbook():
    wb_values = openpyxl.load_workbook(SOURCE, data_only=True)
    wb_formulas = openpyxl.load_workbook(SOURCE, data_only=False)
    tables = []

    for ws in wb_values.worksheets:
        if ws.title == "Instructions":
            continue
        wf = wb_formulas[ws.title]
        hr = table_header_row(ws, ws.title)
        group_name = clean(ws.cell(hr, 3).value) or ws.title

        class_cols = []
        c = 4
        while c <= ws.max_column:
            label = clean(ws.cell(hr, c).value)
            if label is None:
                break
            class_cols.append(c)
            c += 1

        if not class_cols:
            continue

        basis_cols = [col for col in range(class_cols[-1] + 1, min(ws.max_column, class_cols[-1] + 4) + 1)]
        classes = []
        for col in class_cols:
            mult = clean(ws.cell(hr - 1, col).value) if hr > 1 else None
            if not is_number(mult):
                mult = None
            classes.append(
                {
                    "label": normalize_class_label(ws.cell(hr, col).value, mult),
                    "rawLabel": normalize_class_label(ws.cell(hr, col).value, mult),
                    "size": mult,
                }
            )

        rows = []
        irreps = {}
        r = hr + 1
        while r <= ws.max_row:
            first = clean(ws.cell(r, 1).value)
            label = clean(ws.cell(r, 3).value)
            if first in {"Representation", "Reduced Representation", "Direct Product"}:
                break
            if label is None and all(clean(ws.cell(r, col).value) is None for col in class_cols):
                if rows:
                    break
                r += 1
                continue

            values = [normalize_formula(wf.cell(r, col).value) for col in class_cols]
            display_values = [normalize_display(ws.cell(r, col).value) for col in class_cols]
            basis = [normalize_display(ws.cell(r, col).value) for col in basis_cols if clean(ws.cell(r, col).value)]
            raw_basis = [clean(ws.cell(r, col).value) for col in basis_cols if clean(ws.cell(r, col).value)]

            if label or any(value is not None for value in display_values):
                row = {
                    "label": label,
                    "characters": values,
                    "displayCharacters": display_values,
                    "basis": basis,
                }
                rows.append(row)

                if label and label != "..." and all(is_number(v) for v in values):
                    item = irreps.setdefault(
                        label,
                        {
                            "label": label,
                            "characters": values,
                            "displayCharacters": display_values,
                            "basis": [],
                            "linear": False,
                            "rotational": False,
                            "quadratic": False,
                        },
                    )
                    if len(values) == len(class_cols):
                        item["characters"] = values
                        item["displayCharacters"] = display_values
                    for b in basis:
                        if b not in item["basis"]:
                            item["basis"].append(b)
                    basis_text = " ".join(raw_basis)
                    item["linear"] = item["linear"] or has_linear_token(basis_text)
                    item["rotational"] = item["rotational"] or has_rotation_token(basis_text)
                    item["quadratic"] = item["quadratic"] or has_quadratic_token(basis_text)
            r += 1

        sizes = [c["size"] for c in classes]
        order = sum(sizes) if all(is_number(size) for size in sizes) else None
        finite = order is not None and all(all(is_number(v) for v in ir["characters"]) for ir in irreps.values())

        tables.append(
            {
                "id": safe_id(str(group_name)),
                "sheet": ws.title,
                "name": group_name,
                "order": order,
                "finite": finite,
                "classes": classes,
                "rows": rows,
                "irreps": list(irreps.values()),
            }
        )

    return tables


COURSE_NOTES = {
    "workflow": [
        "确定点群，并把每一类对称操作按 character table 的列顺序列出来。",
        "对每一类操作数未移动原子数：只有操作后仍在原位置的原子才贡献 Γ3N。",
        "未移动原子数乘以三维位移向量的特征标，得到 Γ3N 的每一列。",
        "用 ai = (1/h) Σ nR χΓ(R) χi(R) 将 Γ3N 约化为不可约表示。",
        "从 Γ3N 中扣除平动 Γtrans 和转动 Γrot，得到 Γvib。",
        "Γvib 中含 x/y/z 对应的不可约表示为 IR active；含二次函数的不可约表示为 Raman active。",
    ],
    "decisionGuide": [
        {"title": "线性分子", "body": "有无穷多 C∞ 操作。异核线性常见 C∞v，同核且有反心常见 D∞h；有限群约化公式不直接适用。"},
        {"title": "高对称", "body": "四面体、八面体、二十面体优先检查 Td、Oh、Ih；这些通常比 Cn/Dn 系列更合适。"},
        {"title": "主轴 Cn", "body": "先找最高阶旋转轴 Cn，它决定 Cn、Cnv、Cnh、Dn、Dnh、Dnd 等分支的 n。"},
        {"title": "垂直 C2 轴", "body": "若存在 n 条垂直于主轴的 C2 轴，通常进入 Dn 系列；若没有，多半留在 Cn 系列。"},
        {"title": "镜面与反心", "body": "σh 指垂直主轴的镜面，σv/σd 指包含主轴的镜面；i 是反演中心。不要把 σh 和 σv 混用。"},
        {"title": "最低对称", "body": "只有 E 是 C1；只有一个镜面是 Cs；只有反演中心是 Ci。"},
    ],
    "pitfalls": [
        "约化时必须乘以每一类操作的个数 nR，不能只把列相加。",
        "Γ3N 不是原子总数乘 3 后到处填同一个数；每一列都要重新数未移动原子。",
        "被操作移动到等价位置的原子贡献 0；只有留在原位置的原子贡献向量特征标。",
        "扣除平动和转动只能从 Γ3N 约化后的结果中扣，不能从原始特征标里随手减。",
        "IR active 看 x/y/z，Raman active 看 x^2、y^2、z^2、xy、xz、yz。",
        "线性点群 C∞v/D∞h 的表可查，但普通有限群的 1/h 约化公式不能直接套用。",
    ],
    "examples": [
        {
            "title": "H2O, C2v",
            "group": "c2v",
            "fixed": [3, 1, 1, 3],
            "note": "取分子在 yz 平面、z 为 C2 轴：Γvib = 2A1 + B2，A1 与 B2 都 IR/Raman active。",
        },
        {
            "title": "NH3, C3v",
            "group": "c3v",
            "fixed": [4, 1, 2],
            "note": "三角锥：Γvib = 2A1 + 2E，A1 与 E 都 IR/Raman active。",
        },
        {
            "title": "XeOF4, C4v",
            "group": "c4v",
            "fixed": [6, 2, 2, 4, 2],
            "note": "Lecture 5 类型的 AX4O 例题：用预设先看流程，再按你的坐标选择检查每个镜面的未移动原子数。",
        },
    ],
}


if __name__ == "__main__":
    data = {
        "source": str(SOURCE),
        "tables": parse_workbook(),
        **COURSE_NOTES,
    }
    text = json.dumps(data, ensure_ascii=False, indent=2)
    OUT_JSON.write_text(text, encoding="utf-8")
    OUT_JS.write_text("window.CHARACTER_TABLES = " + text + ";\n", encoding="utf-8")
    print(f"wrote {OUT_JSON} and {OUT_JS} with {len(data['tables'])} point groups")
