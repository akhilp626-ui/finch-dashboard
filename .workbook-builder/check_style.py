#!/usr/bin/env python3
"""Check a new XLSX’s Latin typography, title borders, gutter widths and alignment of specified value blocks and period headers."""
import argparse
from bisect import bisect_left, bisect_right
import math
from collections import Counter
import colorsys
import json
from pathlib import Path
import posixpath
import re
from typing import NamedTuple
from xml.etree import ElementTree as ET
from zipfile import ZipFile

M = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
A = "{http://schemas.openxmlformats.org/drawingml/2006/main}"
R = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"
# Match inline dividers in prose. A leading list marker or a unit such as N·m is ordinary notation.
PROSE_DIVIDER = re.compile(r"^[^\S\r\n]*\S.*?(?:[^\S\r\n]·|·[^\S\r\n]|•).*?\S", re.MULTILINE)


def col_number(label):
    value = 0
    for c in label:
        value = value * 26 + ord(c) - 64
    return value


def col_label(number):
    label = ""
    while number:
        number, digit = divmod(number - 1, 26)
        label = chr(65 + digit) + label
    return label


def span(ref):
    match = re.fullmatch(r"([A-Z]+)2(?::([A-Z]+)2)?", ref.upper())
    if match:
        left, right = (col_number(x or match[1]) for x in match.groups())
        if 1 <= left <= right <= 16384:
            return left, right
    raise ValueError("Expected a single row-2 range, for example B2:D2")


def role_arguments(parser):
    for flag, value, explanation in (
        ("cover", "SHEET!B2:BA38", "Print the selected Cover artwork centered on one landscape page"),
        ("output", "SHEET", "Fit the output one page across and repeat all frozen top rows"),
        ("input", "SHEET", "Limit this input or detailed build to one blank cell for printing"),
        ("support", "SHEET", "Set landscape and quarter-inch margins, retaining existing print scope"),
    ):
        parser.add_argument("--print-" + flag, metavar=value, action="append", default=[], help=explanation)


def gutter_spec(value):
    sheet, sep, cols = value.rpartition("!")
    if not sep or not sheet or cols.upper() not in {"A", "A:B"}:
        raise argparse.ArgumentTypeError("Expected Sheet!A or Sheet!A:B")
    return sheet.removeprefix("'").removesuffix("'").replace("''", "'"), 2 if ":" in cols else 1


def area_spec(value):
    sheet, separator, area = value.rpartition("!")
    bounds = re.fullmatch(r"([A-Z]{1,3})([1-9][0-9]*)(?::([A-Z]{1,3})([1-9][0-9]*))?", area.upper())
    if not separator or not sheet or bounds is None:
        raise argparse.ArgumentTypeError("Expected a worksheet range, for example 'Review!C6:D17'")
    left, top, right, bottom = bounds.groups()
    left, top, right, bottom = col_number(left), int(top), col_number(right or left), int(bottom or top)
    if not (1 <= left <= right <= 16384 and 1 <= top <= bottom <= 1048576):
        raise argparse.ArgumentTypeError("Invalid worksheet range bounds")
    return value, sheet.removeprefix("'").removesuffix("'").replace("''", "'"), left, top, right, bottom

# Default SpreadsheetML indexed colors. A workbook can supply its own palette.
INDEXED = (
    "000000 FFFFFF FF0000 00FF00 0000FF FFFF00 FF00FF 00FFFF "
    "000000 FFFFFF FF0000 00FF00 0000FF FFFF00 FF00FF 00FFFF "
    "800000 008000 000080 808000 800080 008080 C0C0C0 808080 "
    "9999FF 993366 FFFFCC CCFFFF 660066 FF8080 0066CC CCCCFF "
    "000080 FF00FF FFFF00 00FFFF 800080 800000 008080 0000FF "
    "00CCFF CCFFFF CCFFCC FFFF99 99CCFF FF99CC CC99FF FFCC99 "
    "3366FF 33CCCC 99CC00 FFCC00 FF9900 FF6600 666699 969696 "
    "003366 339966 003300 333300 993300 993366 333399 333333 "
).split()


def header_fills(styles, theme):
    """Flag strong background colors in header rows selected for a neutral palette."""
    order = ("lt1", "dk1", "lt2", "dk2", *(f"accent{i}" for i in range(1, 7)), "hlink", "folHlink")
    custom = styles.findall(f"{M}colors/{M}indexedColors/{M}rgbColor")

    def color(node):
        if node is None:
            return None
        if node.get("theme") is not None:
            index = int(node.get("theme"))
            if theme is not None and 0 <= index < len(order):
                entry = theme.find(f".//{A}clrScheme/{A}{order[index]}/*")
                if entry is not None:
                    return entry.get("lastClr", entry.get("val"))
        if node.get("indexed") is not None:
            index = int(node.get("indexed"))
            if custom:
                return custom[index].get("rgb") if 0 <= index < len(custom) else None
            return INDEXED[index] if 0 <= index < len(INDEXED) else None
        return node.get("rgb")

    results = []
    for fill in styles.find(M + "fills"):
        pattern = fill.find(M + "patternFill")
        if pattern is not None and pattern.get("patternType", "none") == "none":
            results.append(None)
            continue
        if pattern is None or pattern.get("patternType") != "solid":
            results.append("patterned or gradient header fill")
            continue
        fg = pattern.find(M + "fgColor")
        raw = color(fg)
        if not raw or not re.fullmatch(r"(?:[0-9a-fA-F]{2})?[0-9a-fA-F]{6}", raw):
            results.append("unresolved header color")
            continue
        rgb = raw[-6:].upper()
        channels = [int(rgb[i:i+2], 16) / 255 for i in (0, 2, 4)]
        tint = float(fg.get("tint", 0))
        if tint:
            hue, light, saturation = colorsys.rgb_to_hls(*channels)
            light += tint * (light if tint < 0 else 1 - light)
            channels = colorsys.hls_to_rgb(hue, light, saturation)
        # Allow charcoal and low-chroma slates. Inputs and status colors are outside this scope.
        results.append("#" + rgb if max(channels) - min(channels) > 0.15 else None)
    return results


def cover_pane(value):
    try:
        w, h = map(float, value.lower().split("x"))
        if not all(math.isfinite(n) and n > 0 for n in (w,h)):
            raise ValueError
    except ValueError:
        raise argparse.ArgumentTypeError("Expected worksheet pane width x height in native points, e.g. 1480x607")
    return w, h


def cover_footprint(ws, decorated, pane, digit):
    """Inspect the saved Cover artwork, including edges beyond the print area."""
    right = bottom = 0

    def include(ref):
        nonlocal right, bottom
        match = re.fullmatch(r"\$?([A-Z]+)\$?([1-9]\d*)", ref.split(":")[-1])
        if match:
            right = max(right, col_number(match[1]))
            bottom = max(bottom, int(match[2]))

    native_rows = {}
    for row in ws.iter(M + "row"):
        y = int(row.get("r"))
        if row.get("hidden") in ("1", "true"):
            native_rows[y] = 0
        elif row.get("ht"):
            native_rows[y] = float(row.get("ht"))
        if row.get("customFormat") in ("1", "true") and row.get("s") in decorated:
            include("XFD" + str(y))
        for cell in row.findall(M + "c"):
            if cell.get("s") in decorated or any(child.tag in (M+"f", M+"v", M+"is") for child in cell):
                include(cell.get("r"))
    for merge in ws.iter(M + "mergeCell"):
        include(merge.get("ref"))
    columns = ws.findall(f"{M}cols/{M}col")
    for col in columns:
        if col.get("style") in decorated:
            include(col_label(int(col.get("max"))) + "1048576")
    limits_ok = right <= 209 and bottom <= 100
    result = {"columns":right, "rows":bottom, "withinOuterLimits":limits_ok,
              "paneWidthPt":pane[0], "paneHeightPt":pane[1], "digitWidthPt":digit}
    # A sheet-wide decorative row or column already fails the outside bounds.
    if right == 16384 or bottom == 1048576:
        return dict(result, **{"pass":False})
    props = ws.find(M + "sheetFormatPr")
    settings = props.attrib if props is not None else {}
    row_default = float(settings.get("defaultRowHeight",15))
    def points(characters):
        return max(1, math.floor((256*characters + math.floor(128/digit))*digit/256))
    col_default = points(float(settings.get("defaultColWidth", settings.get("baseColWidth", 8))))
    ordinary_columns = math.ceil(pane[0]/col_default)+1
    ordinary_rows = math.ceil(pane[1]/row_default)+1
    if ordinary_columns * ordinary_rows > 12000:
        return dict(result, ordinaryVisiblePositions=ordinary_columns*ordinary_rows, **{"pass":False})
    # A fine-grid column/row can continue beyond the last painted cell.
    # Read its real size until the entire pane has passed the painted edge.
    column_sizes = [col_default] * 16384
    for col in columns:
        if "width" not in col.attrib and col.get("hidden") not in ("1","true"):
            continue
        size = 0 if col.get("hidden") in ("1","true") else points(float(col.get("width")))
        start, stop = int(col.get("min"))-1, int(col.get("max"))
        column_sizes[start:stop] = [size]*(stop-start)
    def axis_sizes(end, sheet_limit, size_at, pane_length):
        sizes = []
        tail = 0
        for index in range(sheet_limit):
            size = size_at(index)
            if size > 0:
                sizes.append(size)
            if index >= end:
                tail += size
                if tail > pane_length:
                    break
        return sizes
    widths = axis_sizes(right, 16384, column_sizes.__getitem__, pane[0])
    heights = axis_sizes(bottom, 1048576, lambda i: native_rows.get(i+1,row_default), pane[1])
    def visible(sizes, span):
        edges = [0]
        for size in sizes:
            if size > 0:
                edges.append(edges[-1]+size)
        # With first and last cells partly visible, only the interior must fit.
        n = len(edges)-1
        return max((min(n, bisect_left(edges, edges[i+1]+span))-i for i in range(n)), default=0)
    nx, ny = visible(widths,pane[0]), visible(heights,pane[1])
    return dict(result,visibleColumns=nx,visibleRows=ny,visiblePositions=nx*ny,
                **{"pass":limits_ok and nx*ny <= 12000})


# These standard working sheets are also checked when the caller supplies no sheet scope.
DECISION_SHEETS = {"valuation", "summary", "output", "outputs", "dashboard"}
INPUT_SHEETS = {"input", "inputs", "raw", "raw data", "source", "sources", "source data", "actuals", "template"}
DATE_FORMAT_IDS = set(range(14, 23)) | set(range(27, 37)) | set(range(45, 48)) | set(range(50, 59))
MONEY_OR_PERCENT = re.compile(r"^\(?[-+]?(?:[$€£¥]\s*[\d,]+(?:\.\d+)?|[\d,]+(?:\.\d+)?\s*%)\)?$")


def inside(areas, col, row):
    return any(left <= col <= right and top <= row <= bottom for _, _, left, top, right, bottom in areas)


def non_numeric_formats(styles):
    """Exclude date/time headers, text-only formats and invisible result cells."""
    excluded = DATE_FORMAT_IDS | {49}
    for fmt in styles.findall(f"{M}numFmts/{M}numFmt"):
        # Ignore displayed literals, locale/currency markers, colors and conditions.
        code = re.sub(r'"[^"]*"|\\.|_.|\*.', "", fmt.get("formatCode", "")).lower()
        code = re.sub(r"\[(?![hms]+\])[^\]]*\]", "", code)
        if not "".join(code.split(";")[:3]).strip(" @") or re.search(r"[ymdhs]", code):
            excluded.add(int(fmt.get("numFmtId")))
    return excluded


class TableRow(NamedTuple):
    height: float
    labels: set
    numbers: set
    declared: bool


def check_table_row_heights(sheet, rows, counts, issue):
    # A label and values aligned with an adjacent peer identify a table without
    # treating isolated metadata, section bands or dashboard callouts as rows.
    bodies = set()
    for number, row in rows.items():
        previous = rows.get(number - 1)
        if (previous and row.numbers & previous.numbers and row.labels and previous.labels
                and min(row.labels) == min(previous.labels) < min(row.numbers | previous.numbers)):
            bodies.update((number - 1, number))
    for number, row in rows.items():
        following = rows.get(number + 1)
        header = (number + 1 in bodies and not row.numbers and len(row.labels) >= 2
                  and min(following.labels) == min(row.labels) and bool(row.labels & following.numbers))
        if row.declared or number in bodies or header:
            counts["ordinaryTableRows"] += 1
            if not math.isclose(row.height, 14, abs_tol=0.05):
                issue("tableRowHeight", f"{sheet}!{number}: {row.height:g} pt; set this single-line table row to 14 pt")


def audit(path, expected, requested, gutters=(), digit_px=None, result_bodies=(), middle=False, period_headers=(), supporting_labels=(), neutral_headers=(), center_values=(), authored_prose=(), stacked_text=(), cover_sheets=(), pane=(1480,607), cover_digit=None,
          decision_ranges=(), body_size=None, decision_outputs=(), decision_excludes=(), print_inputs=(), print_support=(), preserve_row_heights=(), single_line_rows=()):
    with ZipFile(path) as z:
        def xml(name):
            return ET.fromstring(z.read(name))

        wb = xml("xl/workbook.xml")
        rels = {v.get("Id"): (v.get("Type").rsplit("/", 1)[-1],
                posixpath.normpath(posixpath.join("xl", v.get("Target"))).lstrip("/"))
                for v in xml("xl/_rels/workbook.xml.rels")}
        parts = {kind: part for kind, part in rels.values()}
        styles = xml(parts["styles"])
        theme = xml(parts["theme"]) if "theme" in parts else None
        families, errors, examples = {}, Counter(), {}
        counts = Counter(titleRanges=0)
        title_results = {}
        gutter_sheets = dict(gutters)
        checked_gutters = {}
        checked_bodies = {spec[0]: 0 for spec in result_bodies}
        decision_tabs = {spec[1] for spec in requested} | set(decision_outputs)
        ranges = list(dict.fromkeys([*decision_ranges, *result_bodies]))
        decision_results = {}
        explicit_counts = {spec[0]: 0 for spec in decision_ranges
                           if spec[1] not in decision_excludes and spec[1] not in cover_sheets and spec[1].casefold() != "cover"}
        scoped = any((decision_tabs, ranges, gutters, period_headers, supporting_labels, neutral_headers,
                      center_values, authored_prose, stacked_text, cover_sheets, print_inputs, print_support, single_line_rows))
        excluded_formats = non_numeric_formats(styles)
        body_points = 10 if body_size is None else body_size

        checked_headers = {spec[0]: 0 for spec in period_headers}
        checked_center_values = {spec[0]: 0 for spec in center_values}
        checked_prose = {spec[0]: 0 for spec in authored_prose}
        checked_stacked = {spec[0]: 0 for spec in stacked_text}
        checked_labels = {spec[0]: 0 for spec in supporting_labels}
        checked_neutral = set()
        fills = header_fills(styles, theme) if neutral_headers else []

        def issue(kind, detail):
            errors[kind] += 1
            samples = examples.setdefault(kind, [])
            if len(samples) < 5:
                samples.append(detail)

        def face(kind, value, where):
            counts[kind] += 1
            if not value or value.casefold() != expected.casefold():
                issue(kind, f"{where}: {value or '(unspecified)'}")

        for key in ["major", "minor"]:
            el = theme.find(f".//{A}fontScheme/{A}{key}Font/{A}latin") if theme is not None else None
            families[key] = el.get("typeface") if el is not None else None
            face("theme", families[key], key)

        def font_family(font, name):
            scheme = font.find(M + "scheme")
            if scheme is not None and scheme.get("val") in families:
                return families[scheme.get("val")]
            el = font.find(M + name)
            return el.get("val") if el is not None else None

        fonts = [font_family(f, "name") for f in styles.find(M + "fonts")]
        font_sizes = [float(f.find(M + "sz").get("val")) if f.find(M + "sz") is not None else None
                      for f in styles.find(M + "fonts")]
        xfs = list(styles.find(M + "cellXfs"))
        bases = list(styles.find(M + "cellStyleXfs"))
        named = styles.findall(f"{M}cellStyles/{M}cellStyle")
        normal = next((n for n in named if n.get("builtinId") == "0" or n.get("name") == "Normal"), None)
        calibrated_cover_digit = None
        if normal is None:
            issue("normal", "Missing Normal cell style")
        else:
            normal_id = int(bases[int(normal.get("xfId"))].get("fontId", 0))
            face("normal", fonts[normal_id], "Normal")
            size = styles.find(M + "fonts")[normal_id].find(M + "sz")
            calibrated_font = (fonts[normal_id] or "").casefold() == "helvetica neue"
            if calibrated_font and size is not None and size.get("val") in ("11", "11.0"):
                calibrated_cover_digit = 6
                if digit_px is None:
                    digit_px = 6  # Measured in native Excel for Mac with Normal at 11 pt.

        def component(index, name):
            x = xfs[int(index)]
            use_base = x.get("apply" + name.capitalize()) in ("0", "false") or x.get(name + "Id") is None
            return int((bases[int(x.get("xfId", 0))] if use_base else x).get(name + "Id", 0))

        def number_format_id(index):
            xf = xfs[int(index)]
            if xf.get("applyNumberFormat") in ("0", "false") or xf.get("numFmtId") is None:
                xf = bases[int(xf.get("xfId", 0))]
            return int(xf.get("numFmtId", 0))

        def alignment(style, axis):
            xf = xfs[int(style)]
            align = xf.find(M + "alignment")
            if xf.get("applyAlignment") in ("0", "false") or align is None:
                align = bases[int(xf.get("xfId", 0))].find(M + "alignment")
            return align.get(axis) if align is not None else None

        def string_info(item):
            if item is None:
                return "", []
            runs = item.findall(M + "r")
            text = item.findtext(M + "t", "") + "".join(r.findtext(M + "t", "") for r in runs)
            overrides = [r.find(M + "rPr") for r in runs if r.findtext(M + "t")]
            return text, [f for f in overrides if f is not None and
                               any(f.find(M + k) is not None for k in ("rFont", "scheme"))]

        shared = [string_info(si) for si in xml(parts["sharedStrings"])] if "sharedStrings" in parts else []
        bottoms = [b.find(M + "bottom") for b in styles.find(M + "borders")]
        dxfs = styles.findall(f"{M}dxfs/{M}dxf")
        cover_results = {}
        fill_defs = list(styles.find(M + "fills"))
        border_defs = list(styles.find(M + "borders"))
        def decorative(i):
            fill = fill_defs[component(i, "fill")]
            pattern = fill.find(M + "patternFill")
            return (fill.find(M + "gradientFill") is not None or
                    (pattern is not None and pattern.get("patternType", "none") != "none") or
                    any(edge.get("style") for edge in border_defs[component(i, "border")]))
        decorated = None
        for sheet in wb.find(M + "sheets"):
            name = sheet.get("name")
            kind, location = rels[sheet.get(R + "id")]
            if kind != "worksheet":
                continue
            ws = xml(location)
            counts["worksheets"] += 1
            if name.casefold() == "cover" or name in cover_sheets:
                if decorated is None:
                    decorated = {str(i) for i in range(len(xfs)) if decorative(i)}
                native_digit = cover_digit or calibrated_cover_digit
                footprint = cover_footprint(ws, decorated, pane, native_digit or 6)
                footprint["calibration"] = ("supplied measurement" if cover_digit else
                                            "Helvetica Neue 11, Excel for Mac" if calibrated_cover_digit else
                                            "unverified estimate; supply --cover-digit-pt")
                if native_digit is None:
                    footprint["pass"] = False
                cover_results[name] = footprint
                if not footprint["pass"]:
                    issue("coverGeometry", f"{name}: {footprint}")
            decision_areas = [area for area in ranges if area[1] == name]
            excluded_sheet = name.casefold() == "cover" or name in cover_sheets or name in decision_excludes
            ordinary_sheet = name not in print_inputs and name.casefold() not in INPUT_SHEETS
            auto_decisions = ordinary_sheet and (name in decision_tabs or (not scoped and name.casefold() in DECISION_SHEETS))
            check_decisions = not excluded_sheet and (bool(decision_areas) or auto_decisions)
            skip_headers = [a for a in (*period_headers, *neutral_headers) if a[1] == name]
            measured_areas = [area for area in single_line_rows if area[1] == name]
            check_heights = ((name in decision_tabs or measured_areas) and ordinary_sheet and not excluded_sheet and body_points == 10
                             and name not in print_support and name not in preserve_row_heights
                             and sheet.get("state", "visible") == "visible")
            table_rows = {}
            sheet_format = ws.find(M + "sheetFormatPr")
            default_height = float(sheet_format.get("defaultRowHeight", 15)) if sheet_format is not None else 15
            merge_starts, merge_ends = [], []
            if check_heights:
                for merge in ws.findall(f"{M}mergeCells/{M}mergeCell"):
                    bounds = re.findall(r"[0-9]+", merge.get("ref"))
                    if bounds[0] != bounds[-1]:
                        merge_starts.append(int(bounds[0]))
                        merge_ends.append(int(bounds[-1]))
                merge_starts.sort()
                merge_ends.sort()
            decision_cells = {}
            hidden_cols = [(int(c.get("min")), int(c.get("max")))
                           for c in ws.findall(f"{M}cols/{M}col") if c.get("hidden") in ("1", "true")]
            prose_areas = [area for area in authored_prose if area[1] == name]
            stacked_areas = [area for area in dict.fromkeys(stacked_text) if area[1] == name]
            align_areas = [(spec, attr, expected_value, bucket, kind)
                           for areas, attr, expected_value, bucket, kind in (
                               (result_bodies, "horizontal", "right", checked_bodies, "resultAlignment"),
                               (period_headers, "horizontal", "center", checked_headers, "periodAlignment"),
                               (center_values, "horizontal", "center", checked_center_values, "centerValueAlignment"),
                               (supporting_labels, "indent", "2", checked_labels, "supportingIndent"))
                           for spec in areas if spec[1] == name]
            if name in gutter_sheets:
                checked_gutters[name] = {}
                dims = ws.findall(f"{M}cols/{M}col")
                layout = ws.find(M + "sheetFormatPr")
                for col in range(1, gutter_sheets[name] + 1):
                    c = next((d for d in reversed(dims) if int(d.get("min")) <= col <= int(d.get("max"))), None)
                    width = c.get("width") if c is not None else None
                    if width is None and layout is not None:
                        width = layout.get("defaultColWidth")
                    label = col_label(col)
                    hidden = c is not None and c.get("hidden") in ("1", "true")
                    display = float(layout.get("baseColWidth", 8)) if width is None and layout is not None else None
                    if width is not None and digit_px:
                        # SpreadsheetML widths include padding. Excel displays characters excluding five pixels.
                        px = int((256 * float(width) + 128 // digit_px) * digit_px / 256)
                        display = round((px - 5) / digit_px, 2)
                    checked_gutters[name][label] = {"storedWidth": width, "excelWidth": display, "hidden": hidden}
                    if hidden or display != 2:
                        detail = "supply the Normal font's measured digit width" if not digit_px else "expected visible Excel width 2.00"
                        issue("gutterWidth", f"{name}!{label}: {detail} (saved width {width}, displayed {display})")

            columns = [(int(c.get("min")), int(c.get("max")), int(c.get("style")))
                       for c in ws.findall(f"{M}cols/{M}col") if c.get("style") is not None]
            row2_styles, row2_populated = {}, set()
            row2_default = None

            def inherited(col, row_style):
                return row_style if row_style is not None else next(
                    (style for lo, hi, style in reversed(columns) if lo <= col <= hi), 0)

            for spec, target, left, top, right, end in neutral_headers:
                if name != target:
                    continue
                checked_neutral.add(spec)
                row = ws.find(f"{M}sheetData/{M}row[@r='{top}']")
                if row is None or top != end:
                    issue("neutralHeader", f"{spec}: expected one header row")
                    continue
                cells = {c.get("r"): c for c in row.findall(M + "c")}
                default = row.get("s") if row.get("customFormat") in ("1", "true") else None
                has_label = False
                for col in range(left, right + 1):
                    address = f"{col_label(col)}{top}"
                    cell = cells.get(address)
                    sid = inherited(col, default)
                    if cell is not None:
                        sid = cell.get("s", sid)
                        has_label |= any(cell.find(M + tag) is not None for tag in ("v", "is", "f"))
                    detail = fills[component(sid, "fill")]
                    if detail:
                        issue("neutralHeader", f"{name}!{address}: {detail}")
                if not has_label:
                    issue("neutralHeader", f"{spec}: header range is empty")

            if middle:
                edges = sorted({1, 16385} | {n for lo, hi, _ in columns for n in (lo, hi + 1)})
                for lo, stop in zip(edges, edges[1:]):
                    if alignment(inherited(lo, None), "vertical") != "center":
                        issue("middleColumns", f"{name}!{col_label(lo)}:{col_label(stop - 1)}")

            for row in ws.findall(f"{M}sheetData/{M}row"):
                row_num = int(row.get("r"))
                single_line = (check_heights and row_num >= 5 and row.get("hidden") not in ("1", "true")
                               and bisect_right(merge_starts, row_num) == bisect_left(merge_ends, row_num))
                label_cols, number_cols, declared_cols = set(), set(), set()
                wrap_enabled = measured = False
                decision_row = check_decisions and row_num >= 3 and row.get("hidden") not in ("1", "true")
                previous_label = None
                row_style = row.get("s") if row.get("customFormat") in ("1", "true") else None
                if middle and row_style is not None and alignment(row_style, "vertical") != "center":
                    issue("middleRows", f"{name}!{row.get('r')}")
                if row.get("r") == "2":
                    row2_default = row_style
                for cell in row.findall(M + "c"):
                    addr = cell.get("r")
                    col = col_number(re.match(r"[A-Z]+", addr)[0])
                    sid = cell.get("s")
                    if middle and sid is not None and alignment(sid, "vertical") != "center":
                        issue("middleCells", f"{name}!{addr}")
                    if sid is None:
                        sid = inherited(col, row_style)
                    val, typ = cell.findtext(M + "v"), cell.get("t")
                    text, runs = (val if typ == "str" else "", [])
                    if typ == "s" and val:
                        text, runs = shared[int(val)]
                    elif typ == "inlineStr":
                        text, runs = string_info(cell.find(M + "is"))
                    populated = bool(text) if typ in ("s", "str", "inlineStr") else val not in (None, "")
                    has_formula = cell.find(M + "f") is not None
                    populated = populated or has_formula
                    if row.get("r") == "2":
                        row2_styles[col] = sid
                        if populated:
                            row2_populated.add(col)
                    if populated:
                        where = f"{name}!{addr}"
                        nav_marker = col <= gutter_sheets.get(name, 0) and (text or "").strip().lower() == "x"
                        if single_line and not nav_marker and not any(lo <= col <= hi for lo, hi in hidden_cols):
                            single_line = (font_sizes[component(sid, "font")] == 10
                                           and alignment(sid, "textRotation") in (None, "0")
                                           and "\n" not in (text or "") and "\r" not in (text or ""))
                            wrap_enabled |= alignment(sid, "wrapText") in ("1", "true")
                            measured |= inside(measured_areas, col, row_num)
                            if text:
                                label_cols.add(col)
                            elif typ in (None, "n") and number_format_id(sid) not in excluded_formats:
                                number_cols.add(col)
                            if inside(skip_headers, col, row_num) or inside(decision_areas, col, row_num):
                                declared_cols.add(col)
                        if decision_row and not inside(skip_headers, col, row_num) and not any(lo <= col <= hi for lo, hi in hidden_cols):
                            size = font_sizes[component(sid, "font")]
                            fmt = number_format_id(sid)
                            in_block = inside(decision_areas, col, row_num)
                            amount = (typ in (None, "n") or bool(MONEY_OR_PERCENT.fullmatch((text or "").strip()))
                                      or (typ == "str" and has_formula and not val and (in_block or fmt != 0)))
                            if size is not None and amount and fmt not in excluded_formats:
                                if auto_decisions or in_block:
                                    decision_cells[addr] = size
                                    if previous_label and previous_label[0] == col - 1 and (
                                            auto_decisions or inside(decision_areas, col - 1, row_num)):
                                        _, label, points = previous_label
                                        decision_cells[label] = points
                                    for area in decision_areas:
                                        if area[0] in explicit_counts and inside([area], col, row_num):
                                            explicit_counts[area[0]] += 1
                            previous_label = (col, addr, size) if text and not amount and size is not None else None

                        for spec, _, left, top, right, last in stacked_areas:
                            if left <= col <= right and top <= int(row.get("r")) <= last:
                                checked_stacked[spec] += 1
                                if has_formula and not val:
                                    issue("stackedText", f"{where}: expected saved formula text with two lines")
                                elif sum(bool(line.strip()) for line in re.split(r"[\r\n]+", text or "")) < 2:
                                    issue("stackedText", f"{where}: expected two nonblank lines separated by a line break")
                                if alignment(sid, "wrapText") not in ("1", "true"):
                                    issue("stackedText", f"{where}: enable Wrap Text")
                        for spec, _, left, top, right, last in prose_areas:
                            if left <= col <= right and top <= int(row.get("r")) <= last:
                                if text:
                                    checked_prose[spec] += 1
                                    if PROSE_DIVIDER.search(text):
                                        issue("proseDivider", f"{where}: decorative inline dot or bullet")
                                elif has_formula and (cell.find(M + "v") is None or (not val and typ != "str")):
                                    issue("authoredProse", f"{where}: recalculate and save the formula result")
                        for (spec, _, left, top, right, bottom_row), attr, expected_value, bucket, kind in align_areas:
                            if left <= col <= right and top <= int(row.get("r")) <= bottom_row:
                                bucket[spec] += 1
                                if alignment(sid, attr) != expected_value:
                                    issue(kind, f"{where} requires {attr}={expected_value}")
                        face("cells", fonts[component(sid, "font")], where)
                        for run in runs:
                            face("richTextRuns", font_family(run, "rFont"), where)
                if (single_line and (measured or (name in decision_tabs and not wrap_enabled))
                        and (label_cols or number_cols or declared_cols or measured)):
                    table_rows[row_num] = TableRow(float(row.get("ht", default_height)), label_cols, number_cols, measured or len(declared_cols) >= 2)
                    if measured:
                        counts["observedSingleLineRows"] += 1
            check_table_row_heights(name, table_rows, counts, issue)
            if check_decisions:
                decision_results[name] = {"bodySizePt": body_points, "checkedCells": len(decision_cells)}
                for address, size in decision_cells.items():
                    if size > body_points:
                        issue("decisionFontSize", f"{name}!{address}: {size:g} pt; ordinary body {body_points:g} pt")
            for rule in ws.iter(M + "cfRule"):
                if rule.get("dxfId") is not None:
                    f = dxfs[int(rule.get("dxfId"))].find(M + "font")
                    if f is not None and any(f.find(M + k) is not None for k in ("name", "scheme")):
                        face("conditionalFonts", font_family(f, "name"), name + " conditional style")

            def bottom(col):
                sid = row2_styles[col] if col in row2_styles else inherited(col, row2_default)
                edge = bottoms[component(sid, "border")]
                return edge.get("style") if edge is not None else None

            merges = []
            for cell in ws.findall(f"{M}mergeCells/{M}mergeCell"):
                ref = cell.get("ref")
                if re.fullmatch(r"[A-Z]+2:[A-Z]+2", ref):
                    merges.append(span(ref))
            for spec, target, left, right in requested:
                if target != name:
                    continue
                counts["titleRanges"] += 1
                spacer = ws.find(f"{M}sheetData/{M}row[@r='4']")
                if spacer is not None:
                    occupied = [cell.get("r") for cell in spacer.findall(M + "c")
                                if cell.find(M + "f") is not None or cell.findtext(M + "v")
                                or any(t.text for t in cell.iter(M + "t"))]
                    if spacer.get("hidden") in ("1", "true") or float(spacer.get("ht", 1)) <= 0:
                        issue("titleSpacer", f"{name}!4 must be a visible spacer row")
                    if occupied:
                        issue("titleSpacer", f"{name}!4 must be empty after the subtitle: " + ", ".join(occupied))
                if left not in row2_populated:
                    issue("titleAnchor", spec + " has an empty title cell")
                missing = []
                for col in range(left, right + 1):
                    style = bottom(col)
                    covered = style == "thin" or (style is None and any(
                        left <= a <= col <= b <= right and bottom(a) == "thin" for a, b in merges))
                    if not covered:
                        missing.append(col_label(col) + "2")
                if missing:
                    issue("titleBottom", spec + " missing a thin border at " + ", ".join(missing[:8]))
                overrun = [col_label(c) + "2" for c in (left - 1, right + 1)
                           if 1 <= c <= 16384 and (bottom(c) or any(
                               a <= c <= b and bottom(a) for a, b in merges))]
                if overrun:
                    issue("titleBoundary", spec + " border extends to " + ", ".join(overrun))
                title_results[spec] = {"expectedColumns": right - left + 1, "missing": missing,
                                       "extendsTo": overrun}
        for spec, count in explicit_counts.items():
            if not count:
                issue("decisionRange", "Worksheet or visible numeric decision cell missing: " + spec)
        for spec, count in checked_bodies.items():
            if not count:
                issue("resultBody", "Worksheet or populated result body missing: " + spec)
        for spec, count in checked_prose.items():
            if not count:
                issue("authoredProse", "Worksheet or saved prose missing: " + spec)
        for spec, _, left, top, right, bottom_row in dict.fromkeys(stacked_text):
            if checked_stacked[spec] != (right - left + 1) * (bottom_row - top + 1):
                issue("stackedText", "Missing worksheet or empty stacked-text cell in " + spec)
        for spec, _, left, top, right, bottom_row in period_headers:
            if checked_headers[spec] != (right - left + 1) * (bottom_row - top + 1):
                issue("periodHeader", "Missing worksheet or empty period header in " + spec)
        for spec, _, left, top, right, bottom_row in supporting_labels:
            if checked_labels[spec] != (right - left + 1) * (bottom_row - top + 1):
                issue("supportingLabels", "Missing worksheet or empty supporting label in " + spec)
        for spec, _, left, top, right, bottom_row in center_values:
            if checked_center_values[spec] != (right - left + 1) * (bottom_row - top + 1):
                issue("centerValue", "Missing worksheet or empty case or decision cell in " + spec)
        for missing_sheet in gutter_sheets.keys() - checked_gutters.keys():
            issue("gutterSheet", "Worksheet not found: " + missing_sheet)
        for spec, *_ in neutral_headers:
            if spec not in checked_neutral:
                issue("neutralHeader", "Worksheet not found: " + spec)
        for spec, *_ in requested:
            if spec not in title_results:
                issue("titleSheet", "Worksheet not found: " + spec)

        for part in xml("[Content_Types].xml"):
            mime = part.get("ContentType", "")
            if mime.endswith(("themeOverride+xml", "chartEx+xml")):
                issue("unverified", "Unsupported chart/theme override: " + str(part.get("PartName")))
            if not mime.endswith(("drawingml.chart+xml", "chartstyle+xml", "chartStyle+xml")):
                continue
            where = part.get("PartName").lstrip("/")
            obj = xml(where)
            if mime.endswith("drawingml.chart+xml"):
                counts["charts"] += 1
                face("chartThemeDefault", families["minor"], where)
            for latin in obj.iter(A + "latin"):
                value = latin.get("typeface")
                face("chartTypefaces", {"+mn-lt": families["minor"], "+mj-lt": families["major"]}.get(value, value), where)
        return {"workbook": str(path), "expected": expected, "pass": not errors,
                "checked": dict(counts), "titleRanges": title_results, "gutters": checked_gutters, "resultBodies": checked_bodies, "periodHeaders": checked_headers,
                "supportingLabels": checked_labels, "neutralHeaders": sorted(checked_neutral), "centerValues": checked_center_values,
                "authoredProse": checked_prose, "stackedText": checked_stacked, "decisionFontSizes": decision_results,
                "violations": dict(errors), "examples": examples, "coverGeometry":cover_results,
                "scope": "Saved Latin typography on worksheet cells and standard charts. Title spans are caller-specified; immediate neighbors are checked. Rendering, installed fonts, external templates and non-Latin fallback are outside this check."}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("workbook", type=Path)
    parser.add_argument("--font", default="Helvetica Neue")
    parser.add_argument("--decision-range", "--decision-block", type=area_spec, action="append", default=[], metavar="SHEET!B5:C9",
                        help="Check numeric results and adjacent labels against ordinary body size within this block")
    parser.add_argument("--body-size", type=float, metavar="PT",
                        help="Numeric body size in points (default 10); specify the size prescribed by a supplied template")
    parser.add_argument("--preserve-row-heights", action="append", default=[], metavar="SHEET",
                        help="Retain row dimensions explicitly requested or supplied by the template on this sheet")
    parser.add_argument("--single-line-rows", type=area_spec, action="append", default=[], metavar="SHEET!B8:F11",
                        help="Check ordinary 10 pt table rows independently observed to fit one line at their final widths, including wrap-enabled text")
    parser.add_argument("--decision-exclude", action="append", default=[], metavar="SHEET",
                        help="Exclude an explicitly requested exception or retained worksheet from decision-font checks")
    parser.add_argument("--stacked-text", type=area_spec, action="append", default=[], metavar="SHEET!B5:C6",
                        help="Each designated cell must contain two nonblank lines and have Wrap Text enabled. Check row height in Excel.")
    parser.add_argument("--authored-prose", type=area_spec, action="append", default=[], metavar="SHEET!B5:C6",
                        help="Check saved reader-facing prose for decorative inline dividers. Exclude source quotations and mathematical expressions.")
    parser.add_argument("--center-value", type=area_spec, action="append", default=[], metavar="SHEET!B5",
                        help="Key case selector, linked case display or standalone decision value")
    parser.add_argument("--middle", action="store_true", help="Check effective sheet-wide vertical Middle and all overrides")
    parser.add_argument("--title", action="append", default=[], metavar="SHEET!B2:D2")
    parser.add_argument("--gutter", type=gutter_spec, action="append", default=[], metavar="SHEET!A[:B]")
    parser.add_argument("--result-body", type=area_spec, action="append", default=[], metavar="SHEET!C6:D17",
                        help="Mixed numeric and text result body, excluding headers, labels and notes")
    parser.add_argument("--period-header", type=area_spec, action="append", default=[], metavar="SHEET!C6:N6",
                        help="Visible time-series header cells, excluding labels and grouping rows")
    parser.add_argument("--supporting-labels", type=area_spec, action="append", default=[], metavar="SHEET!B16:B17",
                        help="Supporting growth and margin labels that should have two levels of native indentation")
    parser.add_argument("--neutral-header", type=area_spec, action="append", default=[], metavar="SHEET!B7:G7",
                        help="Unbranded section or period header row. Flag strong background colors (RGB channel spread above 15%%).")
    parser.add_argument("--gutter-digit-px", type=int, help="Measured maximum digit width of the workbook Normal font at 96 DPI")
    parser.add_argument("--cover-pane-pt", type=cover_pane, default=(1480,607), metavar="WIDTHxHEIGHT",
                        help="Measured worksheet pane in native points at 100%% zoom, default 1480x607")
    parser.add_argument("--cover-digit-pt", type=float, help="Native width of the Normal font digit in points")
    role_arguments(parser)
    args = parser.parse_args()
    if args.cover_digit_pt is not None and not (math.isfinite(args.cover_digit_pt) and args.cover_digit_pt > 0):
        parser.error("Expected a positive Normal font digit width in points")
    if args.body_size is not None and not (math.isfinite(args.body_size) and args.body_size > 0):
        parser.error("Expected a positive finite body size in points")
    if args.gutter_digit_px is not None and args.gutter_digit_px <= 0:
        parser.error("Expected a positive digit width")
    if not args.font.strip():
        parser.error("Expected a font family name")
    specs = []
    for title in args.title:
        try:
            sheet, addr = title.rsplit("!", 1)
            if sheet.startswith("'") and sheet.endswith("'"):
                sheet = sheet[1:-1].replace("''", "'")
            specs.append((title, sheet, *span(addr)))
        except ValueError as exc:
            parser.error(str(exc))
    cover_sheets = set()
    for value in args.print_cover:
        tab, _, ref = value.rpartition("!")
        cover_sheets.add(area_spec(tab + "!" + ref.replace("$",""))[1])
    result = audit(args.workbook, args.font.strip(), specs, args.gutter, args.gutter_digit_px, args.result_body, args.middle, args.period_header, args.supporting_labels, args.neutral_header, args.center_value, args.authored_prose, args.stacked_text, cover_sheets, args.cover_pane_pt, args.cover_digit_pt,
                   args.decision_range, args.body_size, args.print_output, args.decision_exclude, args.print_input, args.print_support, args.preserve_row_heights, args.single_line_rows)
    if any((args.print_cover, args.print_output, args.print_input, args.print_support)):
        from runpy import run_path
        print_layout = run_path(str(Path(__file__).with_name("print_layout.py")))
        with ZipFile(args.workbook) as src:
            differences = print_layout["print_parts"](src, covers=args.print_cover, outputs=args.print_output,
                                                      inputs=args.print_input, supports=args.print_support)
            mismatches = [name for name, value in differences.items()
                          if ET.canonicalize(src.read(name)) != ET.canonicalize(value)]
        result["printLayout"] = {"pass": not mismatches, "mismatchedParts": mismatches}
        result["pass"] &= not mismatches
    print(json.dumps(result, indent=2))
    raise SystemExit(0 if result["pass"] else 1)
