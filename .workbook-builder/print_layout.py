"""Apply explicitly selected sheet print roles or legacy layout overrides."""
import posixpath
from pathlib import Path
from runpy import run_path
import re

from lxml import etree as ET

style_checks = run_path(str(Path(__file__).with_name("check_style.py")))
col_number, col_label, area_spec = (style_checks[k] for k in ("col_number", "col_label", "area_spec"))
RANK = run_path(str(Path(__file__).with_name("check_worksheet_order.py")))["RANK"]


S = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
R = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"


def xml(source, part):
    return ET.fromstring(source.read(part), ET.XMLParser(resolve_entities=False, no_network=True))


def insert_before(parent, tag, following):
    child = parent.find(S + tag)
    if child is None:
        child = ET.Element(S + tag)
        index = next((i for i, node in enumerate(parent) if node.tag in following), len(parent))
        parent.insert(index, child)
    return child


def repeated_columns(value):
    sheet, _, cols = value.rpartition("!")
    if len(sheet) >= 2 and sheet[0] == sheet[-1] == "'":
        sheet = sheet[1:-1].replace("''", "'")
    match = re.fullmatch(r"([A-Z]{1,3}):([A-Z]{1,3})", cols.upper())
    if not sheet or not match or not 1 <= col_number(match[1]) <= col_number(match[2]) <= 16384:
        raise ValueError("Expected a sheet and its label columns, for example Schedule!B:D")
    return sheet, f"${match[1]}:${match[2]}"


def repeated_rows(value):
    sheet, _, rows = value.rpartition("!")
    if len(sheet) >= 2 and sheet[0] == sheet[-1] == "'":
        sheet = sheet[1:-1].replace("''", "'")
    match = re.fullmatch(r"([1-9]\d{0,6}):([1-9]\d{0,6})", rows)
    if not sheet or not match or not 1 <= int(match[1]) <= int(match[2]) <= 1048576:
        raise ValueError("Expected a sheet and its header rows, for example Schedule!6:7")
    return sheet, f"${match[1]}:${match[2]}"


def add_print_title(workbook, name, idx, interval):
    following = "calcPr oleSize customWorkbookViews pivotCaches smartTagPr smartTagTypes webPublishing fileRecoveryPr webPublishObjects extLst"
    names = insert_before(workbook, "definedNames", {S + key for key in following.split()})
    local = [n for n in names if n.get("name") == "_xlnm.Print_Titles" and n.get("localSheetId") == str(idx)]
    quoted = "'" + name.replace("'", "''") + "'"
    term = quoted + "!" + interval
    if not local:
        ET.SubElement(names, S + "definedName", name="_xlnm.Print_Titles", localSheetId=str(idx)).text = term
        return
    if len(local) != 1:
        raise ValueError(f"Ambiguous print titles on {name}")
    old = local[0].text or ""
    # A quoted worksheet name may itself contain a comma.
    qualifier = rf"(?:{re.escape(quoted)}|{re.escape(name)})!"
    part = qualifier + r"(\$(?:[A-Z]{1,3}:\$[A-Z]{1,3}|[1-9]\d*:\$[1-9]\d*))"
    union = re.fullmatch(rf"{part}(?:,{part})?", old)
    if union:
        intervals = [x for x in union.groups() if x]
        same_axis = [x for x in intervals if x[1].isdigit() == interval[1].isdigit()]
        if same_axis == [interval] and len({x[1].isdigit() for x in intervals}) == len(intervals):
            return
        if not same_axis and len(intervals) == 1:
            local[0].text = old + "," + term
            return
    raise ValueError(f"Existing print titles need review on {name}")


role_arguments = style_checks["role_arguments"]


def scoped_name(workbook, kind, idx):
    names = workbook.find(S + "definedNames")
    if names is None:
        return None
    matching = [n for n in names if n.get("name") == "_xlnm." + kind and n.get("localSheetId") == str(idx)]
    if len(matching) > 1:
        raise ValueError("Multiple local print names for one sheet")
    return matching[0] if matching else None


def set_area(workbook, sheet, idx, area):
    node = scoped_name(workbook, "Print_Area", idx)
    if node is None:
        following = "calcPr oleSize customWorkbookViews pivotCaches smartTagPr smartTagTypes webPublishing fileRecoveryPr webPublishObjects extLst"
        names = insert_before(workbook, "definedNames", {S + key for key in following.split()})
        node = ET.SubElement(names, S + "definedName", name="_xlnm.Print_Area", localSheetId=str(idx))
    node.text = "'" + sheet.replace("'", "''") + "'!" + area


def clear_title_rows(workbook, sheet, idx, all_axes=False):
    node = scoped_name(workbook, "Print_Titles", idx)
    if node is None:
        return
    if not all_axes:
        qualifier = rf"(?:'{re.escape(sheet.replace(chr(39), chr(39) * 2))}'|{re.escape(sheet)})!"
        token = qualifier + r"(\$(?:[A-Z]{1,3}:\$[A-Z]{1,3}|[1-9]\d*:\$[1-9]\d*))"
        matches = list(re.finditer(token, node.text or ""))
        if ",".join(match[0] for match in matches) != (node.text or ""):
            raise ValueError(f"Existing print titles need review on {sheet}")
        keep = [match[0] for match in matches if not match[1][1].isdigit()]
        if keep:
            node.text = ",".join(keep)
            return
    node.getparent().remove(node)


def blank_print_cell(root):
    occupied = {}
    for cell in root.iter(S + "c"):
        if any(cell.find(S + tag) is not None for tag in ("v", "is", "f")):
            col, row = re.fullmatch(r"([A-Z]+)([1-9]\d*)", cell.get("r")).groups()
            occupied.setdefault(int(row), set()).add(col_number(col))
    merged = [area_spec("tab!" + m.get("ref"))[2:] for m in root.iter(S + "mergeCell")]
    candidates = {1, *(r + 1 for r in occupied), *(b + 1 for _, _, _, b in merged)}
    closest = None
    for y in sorted(candidates):
        if y > 1048576 or (closest and y - 1 >= closest[0]):
            break
        blocked = occupied.get(y, set())
        rectangles = [(l, r) for l, t, r, b in merged if t <= y <= b]
        x = 1
        while x <= 16384:
            end = max((r for l, r in rectangles if l <= x <= r), default=0)
            if end:
                x = end + 1
            elif x in blocked:
                x += 1
            else:
                distance = x + y - 2
                if closest is None or distance < closest[0]:
                    closest = (distance, x, y)
                break
    if closest:
        _, x, y = closest
        return "$" + col_label(x) + "$" + str(y)
    raise ValueError("The sheet has no blank cell for the input print area")


def role_layout(workbook, root, name, idx, role, area, receipt):
    def element(tag):
        return insert_before(root, tag, {S + key for key in RANK if RANK[key] > RANK[tag]})
    setup = element("pageSetup")
    setup.set("orientation", "landscape")
    margins = element("pageMargins")
    for edge in ("left", "right", "top", "bottom"):
        margins.set(edge, "0.25")
    for edge in ("header", "footer"):
        if margins.get(edge) is None:
            margins.set(edge, "0")
    if role == "support":
        return
    if role == "input":
        target = blank_print_cell(root)
        set_area(workbook, name, idx, target)
        clear_title_rows(workbook, name, idx, all_axes=True)
        if target != "$A$1" and receipt is not None:
            receipt.append(f"{name}: A1 is occupied or merged. Preserved its contents and used {target}.")
        return
    props = element("sheetPr")
    insert_before(props, "pageSetUpPr", set()).set("fitToPage", "1")
    setup.attrib.pop("scale", None)
    setup.set("fitToWidth", "1")
    setup.set("fitToHeight", "1" if role == "cover" else "0")
    if role == "output":
        clear_title_rows(workbook, name, idx)
        # A split pane can use twips. Only a frozen (or frozenSplit) ySplit is a row count.
        pane = root.find(f"{S}sheetViews/{S}sheetView/{S}pane")
        count = int(float(pane.get("ySplit", "0"))) if pane is not None and pane.get("state") in ("frozen", "frozenSplit") else 0
        if count:
            add_print_title(workbook, name, idx, f"$1:${count}")
        return
    set_area(workbook, name, idx, area)
    clear_title_rows(workbook, name, idx, all_axes=True)
    printing = element("printOptions")
    for k in ("headings", "gridLines"):
        printing.set(k, "0")
    for k in ("horizontalCentered", "verticalCentered"):
        printing.set(k, "1")
    for edge in ("header", "footer"):
        margins.set(edge, "0")
    if not any(k in setup.attrib for k in ("paperSize", "paperWidth", "paperHeight")):
        setup.set("paperSize", "1")   # Letter; preserve a supplied paper size
    header = root.find(S + "headerFooter")
    if header is not None:
        root.remove(header)


def print_parts(source, one_wide=(), repeat_labels=(), repeat_headers=(), *,
                covers=(), outputs=(), inputs=(), supports=(), receipt=None):
    if not any((one_wide, repeat_labels, repeat_headers, covers, outputs, inputs, supports)):
        return {}
    workbook_part = "xl/workbook.xml"
    workbook = xml(source, workbook_part)
    sheets = workbook.find(S + "sheets")
    rels = {rel.get("Id"): rel for rel in xml(source, "xl/_rels/workbook.xml.rels")}
    layouts = [(name, None) for name in one_wide] + [repeated_columns(value) for value in repeat_labels]
    by_name = {sheet.get("name"): (i, sheet) for i, sheet in enumerate(sheets)}
    if len({name for name, _ in layouts}) != len(layouts):
        raise ValueError("Select one print layout per sheet")
    replacements = {}
    for name, columns in layouts:
        if name not in by_name:
            raise ValueError(f"Unknown print sheet: {name}")
        idx, sheet = by_name[name]
        rel = rels[sheet.get(R + "id")]
        if rel.get("TargetMode") == "External" or not rel.get("Type", "").endswith("/worksheet"):
            raise ValueError(f"Expected a worksheet: {name}")
        part = posixpath.normpath(posixpath.join("xl", rel.get("Target"))).lstrip("/")
        root = xml(source, part)
        sheet_pr = insert_before(root, "sheetPr", {S + key for key in RANK if key != "sheetPr"})
        # pageSetUpPr is last within sheetPr. Row heights and cell formatting are untouched.
        fit = insert_before(sheet_pr, "pageSetUpPr", set())
        fit.set("fitToPage", "0" if columns else "1")
        setup = insert_before(root, "pageSetup", {S + key for key in RANK if RANK[key] > RANK["pageSetup"]})
        setup.set("orientation", "landscape")
        if columns:
            setup.set("scale", "100")
            for attr in ("fitToWidth", "fitToHeight"):
                setup.attrib.pop(attr, None)
            add_print_title(workbook, name, idx, columns)
        else:
            setup.attrib.pop("scale", None)
            setup.set("fitToWidth", "1")
            setup.set("fitToHeight", "0")
        replacements[part] = ET.tostring(root, encoding="UTF-8", xml_declaration=True)
    for name, rows in map(repeated_rows, repeat_headers):
        if name not in by_name:
            raise ValueError(f"Unknown print sheet: {name}")
        idx, sheet = by_name[name]
        rel = rels[sheet.get(R + "id")]
        if rel.get("TargetMode") == "External" or not rel.get("Type", "").endswith("/worksheet"):
            raise ValueError(f"Expected a worksheet: {name}")
        add_print_title(workbook, name, idx, rows)
    roles = [(name, "output", None) for name in outputs]
    roles += [(name, "input", None) for name in inputs] + [(name, "support", None) for name in supports]
    for value in covers:
        sheet, _, ref = value.rpartition("!")
        _, name, left, top, right, bottom = area_spec(sheet + "!" + ref.replace("$", ""))
        roles.append((name, "cover", f"${col_label(left)}${top}:${col_label(right)}${bottom}"))
    assigned = [name for name, _, _ in roles]
    legacy = {name for name, _ in layouts} | {repeated_rows(r)[0] for r in repeat_headers}
    if len(assigned) != len(set(assigned)) or (legacy & set(assigned)):
        raise ValueError("Supply one print role or an explicit legacy layout per sheet")
    for name, role, area in roles:
        if name not in by_name:
            raise ValueError(f"Unknown print sheet: {name}")
        idx, sheet = by_name[name]
        rel = rels[sheet.get(R + "id")]
        if rel.get("TargetMode") == "External" or not rel.get("Type", "").endswith("/worksheet"):
            raise ValueError(f"Expected a worksheet: {name}")
        part = posixpath.normpath(posixpath.join("xl", rel.get("Target"))).lstrip("/")
        root = xml(source, part)
        role_layout(workbook, root, name, idx, role, area, receipt)
        replacements[part] = ET.tostring(root, encoding="UTF-8", xml_declaration=True)
    if repeat_labels or repeat_headers or any(role != "support" for _, role, _ in roles):
        replacements[workbook_part] = ET.tostring(workbook, encoding="UTF-8", xml_declaration=True)
    return {name: data for name, data in replacements.items() if data != source.read(name)}
