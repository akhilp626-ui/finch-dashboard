#!/usr/bin/env python3
"""Set calculation and formatting defaults on an exported Excel workbook."""
import argparse
from copy import copy, deepcopy
from pathlib import Path
from runpy import run_path
from tempfile import NamedTemporaryFile
from zipfile import ZipFile
import os
import posixpath
import shutil
import stat

from lxml import etree as ET

layout = run_path(str(Path(__file__).with_name("print_layout.py")))
print_parts = layout["print_parts"]
style_checks = run_path(str(Path(__file__).with_name("check_style.py")))
area_spec = style_checks["area_spec"]

S = '{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'
A = '{http://schemas.openxmlformats.org/drawingml/2006/main}'
STYLES = 'xl/styles.xml'
THEME = 'xl/theme/theme1.xml'


def normal_font(root, family):
    named = root.findall(f'{S}cellStyles/{S}cellStyle')
    normal = [s for s in named if s.get('builtinId') == '0' or s.get('name') == 'Normal']
    if len(normal) != 1:
        raise ValueError('Expected one Normal style')
    style_id = int(normal[0].get('xfId'))
    if any(s is not normal[0] and int(s.get('xfId')) == style_id for s in named):
        raise ValueError('Normal shares a base format with another named style')
    style = root.find(f'{S}cellStyleXfs')[style_id]
    default = root.find(f'{S}cellXfs')[0]
    old_id = style.get('fontId', '0')
    if default.get('xfId', '0') != str(style_id) or default.get('fontId', '0') != old_id:
        raise ValueError('The default cell and Normal reference different base styles or fonts')
    fonts = root.find(f'{S}fonts')
    old = fonts[int(old_id)]
    name = old.find(f'{S}name')
    if name is not None and name.get('val') == family:
        return False
    # A shared font can also be an explicit choice on another style. Keep that
    # record intact and give Normal its own record when necessary.
    elsewhere = any(x is not style and x is not default and x.get('fontId', '0') == old_id
                    for group in ('cellStyleXfs', 'cellXfs') for x in root.find(S + group))
    font = deepcopy(old) if elsewhere else old
    name = font.find(f'{S}name')
    if name is None:
        name = ET.SubElement(font, S + 'name')
    name.set('val', family)
    if elsewhere:
        fingerprint = ET.tostring(font, method='c14n')
        dest_id = next((i for i, f in enumerate(fonts)
                        if ET.tostring(f, method='c14n') == fingerprint), len(fonts))
        if dest_id == len(fonts):
            fonts.append(font)
            fonts.set('count', str(len(fonts)))
        for xf in (style, default):
            xf.set('fontId', str(dest_id))
    return True


def theme_fonts(root, family):
    scheme = root.find(f'{A}themeElements/{A}fontScheme')
    changed = False
    for name in ('majorFont', 'minorFont'):
        latin = scheme.find(f'{A}{name}/{A}latin') if scheme is not None else None
        if latin is None:
            raise ValueError(f'Missing {name} Latin theme font')
        if latin.get('typeface') != family:
            latin.set('typeface', family)
            changed = True
    return changed


def middle_formats(styles):
    """Set vertical alignment on the existing base and cell formats, including Normal."""
    bases = styles.find(S + 'cellStyleXfs')
    cells = styles.find(S + 'cellXfs')
    for group in (bases, cells):
        for xf in group:
            align = xf.find(S + 'alignment')
            if group is cells and (align is None or xf.get('applyAlignment') in ('0', 'false')):
                inherited = bases[int(xf.get('xfId', 0))].find(S + 'alignment')
                if align is not None:
                    xf.remove(align)
                align = deepcopy(inherited)
                xf.insert(0, align)
            if align is None:
                align = ET.Element(S + 'alignment')
                xf.insert(0, align)
            align.set('vertical', 'center')
            xf.set('applyAlignment', '1')


def worksheet_parts(src):
    workbook = layout["xml"](src, "xl/workbook.xml")
    rels = {r.get("Id"): r for r in layout["xml"](src, "xl/_rels/workbook.xml.rels")}
    sheets = {s.get("name"): rels[s.get(layout["R"] + "id")] for s in workbook.find(S + "sheets")}
    return {name: posixpath.normpath(posixpath.join("xl", rel.get("Target"))).lstrip("/")
            for name, rel in sheets.items() if rel.get("TargetMode") != "External" and rel.get("Type", "").endswith("/worksheet")}


def collapse_time_helpers(src, replacements, specs):
    """Group the nominated time keys immediately above their visible period header."""
    sheets = worksheet_parts(src)
    for spec in specs:
        name, interval = layout["repeated_rows"](spec)
        first, last = map(int, interval.replace("$", "").split(":"))
        if name not in sheets:
            raise ValueError(f"Expected an existing worksheet: {name}")
        part = sheets[name]
        tree = ET.fromstring(replacements.get(part) or src.read(part), ET.XMLParser(resolve_entities=False, no_network=True))
        rows = {int(row.get("r")): row for row in tree.findall(f"{S}sheetData/{S}row")}
        helpers = [rows[n] for n in sorted(rows) if first <= n <= last]
        header = rows.get(last + 1)
        if (len(helpers) != last - first + 1 or header is None or header.get("hidden") in ("1", "true")
                or any(not row.xpath("./x:c[x:v or x:f or x:is]", namespaces={"x": S[1:-1]}) for row in [*helpers, header])):
            raise ValueError(f"Select populated helper rows directly above a visible period header: {spec}")
        outline = tree.find(f"{S}sheetPr/{S}outlinePr")
        above = outline is not None and outline.get("summaryBelow") in ("0", "false")
        marker = rows.get(first - 1) if above else header
        if marker is None or (above and marker.get("hidden") in ("1", "true")):
            raise ValueError(f"The existing outline needs a visible row for its expand control: {spec}")
        previous = rows.get(first - 1)
        if any(int(r.get("outlineLevel", 0)) for r in (previous, header) if r is not None):
            raise ValueError(f"Time helpers would overlap an adjacent outline: {spec}")
        levels = {int(row.get("outlineLevel", 0)) for row in helpers}
        if levels not in ({0}, {1}):
            raise ValueError(f"Preserve the existing nested outline or choose a separate helper block: {spec}")
        if ((outline is not None and outline.get("showOutlineSymbols") in ("0", "false")) or
                any(view.get("showOutlineSymbols") in ("0", "false") for view in tree.findall(f"{S}sheetViews/{S}sheetView"))):
            raise ValueError(f"Outline controls are disabled on {name}")
        before = ET.tostring(tree)
        for row in helpers:
            row.set("outlineLevel", "1")
            row.set("hidden", "1")
        marker.set("collapsed", "1")
        fmt = tree.find(S + "sheetFormatPr")
        if fmt is not None:
            fmt.set("outlineLevelRow", str(max(1, int(fmt.get("outlineLevelRow", 0)))))
        if ET.tostring(tree) != before:
            replacements[part] = ET.tostring(tree, encoding="UTF-8", xml_declaration=True)


def indent_supporting_labels(src, replacements, styles, ranges):
    """Apply native indent only to the named label cells on newly authored sheets."""
    sheets = worksheet_parts(src)
    formats = styles.find(S + "cellXfs")
    bases = styles.find(S + "cellStyleXfs")
    used = {ET.tostring(x, method="c14n"): i for i, x in enumerate(formats)}
    for spec, name, left, top, right, bottom in ranges:
        if left != right or name not in sheets:
            raise ValueError(f"Expected one label column on an existing worksheet: {spec}")
        part = sheets[name]
        tree = ET.fromstring(replacements.get(part) or src.read(part), ET.XMLParser(resolve_entities=False, no_network=True))
        column = next((int(c.get("style", 0)) for c in reversed(tree.findall(f"{S}cols/{S}col"))
                       if int(c.get("min")) <= left <= int(c.get("max"))), 0)
        cells = tree.find(S + "sheetData")
        label = style_checks["col_label"](left)
        changed = False
        for row in range(top, bottom + 1):
            cell = cells.find(f"{S}row[@r='{row}']/{S}c[@r='{label}{row}']")
            if cell is None or cell.get("t") not in ("s", "str", "inlineStr"):
                raise ValueError(f"Expected a text label at {name}!{label}{row}")
            parent = cell.getparent()
            fallback = parent.get("s", column) if parent.get("customFormat") in ("1", "true") else column
            index = int(cell.get("s", fallback))
            fmt = deepcopy(formats[index])
            align = fmt.find(S + "alignment")
            if align is None or fmt.get("applyAlignment") in ("0", "false"):
                if align is not None:
                    fmt.remove(align)
                base = bases[int(fmt.get("xfId", 0))].find(S + "alignment")
                align = deepcopy(base) if base is not None else ET.Element(S + "alignment")
                fmt.insert(0, align)
            align.set("horizontal", "left")
            align.set("indent", "2")
            fmt.set("applyAlignment", "1")
            key = ET.tostring(fmt, method="c14n")
            new = used.get(key)
            if new is None:
                new = len(formats)
                used[key] = new
                formats.append(fmt)
                formats.set("count", str(len(formats)))
            if new != index:
                cell.set("s", str(new))
                changed = True
        if changed:
            replacements[part] = ET.tostring(tree, encoding="UTF-8", xml_declaration=True)


def set_calculation_defaults(src, replacements):
    part = 'xl/workbook.xml'
    if src.namelist().count(part) != 1:
        raise ValueError(f'Expected one {part}')
    if part in replacements:
        workbook = ET.fromstring(replacements[part], ET.XMLParser(resolve_entities=False, no_network=True))
    else:
        workbook = layout['xml'](src, part)
    namespace = ET.QName(workbook).namespace
    if namespace not in (S[1:-1], 'http://purl.oclc.org/ooxml/spreadsheetml/main'):
        raise ValueError('Expected an Excel workbook namespace')
    tag = f'{{{namespace}}}'
    calc = workbook.find(tag + 'calcPr')
    if calc is None:
        # calcPr follows definedNames and precedes these optional workbook children.
        following = {tag + name for name in ('oleSize', 'customWorkbookViews', 'pivotCaches', 'smartTagPr',
                                              'smartTagTypes', 'webPublishing', 'fileRecoveryPr', 'webPublishObjects', 'extLst')}
        calc = ET.Element(tag + 'calcPr')
        pos = next((i for i, child in enumerate(workbook) if child.tag in following), len(workbook))
        workbook.insert(pos, calc)
    defaults = {'calcMode': 'autoNoTable', 'iterate': '1', 'iterateCount': '100', 'iterateDelta': '0.001'}
    if all(calc.get(key) == value for key, value in defaults.items()):
        return
    calc.attrib.update(defaults)
    replacements[part] = ET.tostring(workbook, encoding='UTF-8', xml_declaration=True)


def set_default_font(path, family='Helvetica Neue', middle=False, one_wide=(), repeat_labels=(), repeat_headers=(), supporting_labels=(), time_helpers=(), *, covers=(), outputs=(), inputs=(), supports=(), receipt=None, calculation_only=False, keep_calculation=False):
    path = Path(path)
    if not family.strip() or path.is_symlink():
        raise ValueError('Supply a font family and a regular workbook path')
    if calculation_only and (keep_calculation or family != 'Helvetica Neue' or any(
            (middle, one_wide, repeat_labels, repeat_headers, supporting_labels, time_helpers, covers, outputs, inputs, supports))):
        raise ValueError('Use --calculation-only on its own')
    temp = None
    try:
        with ZipFile(path) as src:
            replacements = print_parts(src, one_wide, repeat_labels, repeat_headers, covers=covers, outputs=outputs, inputs=inputs, supports=supports, receipt=receipt)
            if time_helpers:
                collapse_time_helpers(src, replacements, time_helpers)
            if not keep_calculation:
                set_calculation_defaults(src, replacements)
            format_parts = () if calculation_only else ((STYLES, normal_font), (THEME, theme_fonts))
            for part, edit in format_parts:
                if src.namelist().count(part) != 1:
                    raise ValueError(f'Expected one {part}')
                root = ET.fromstring(src.read(part), ET.XMLParser(resolve_entities=False, no_network=True))
                before = ET.tostring(root)
                edit(root, family)
                if part == STYLES and middle:
                    middle_formats(root)
                if part == STYLES and supporting_labels:
                    indent_supporting_labels(src, replacements, root, supporting_labels)
                if ET.tostring(root) != before:
                    replacements[part] = ET.tostring(root, encoding='UTF-8', xml_declaration=True)
            if not any(src.read(part) != data for part, data in replacements.items()):
                return False
            with NamedTemporaryFile(dir=path.parent, prefix='.' + path.name + '.', delete=False) as tmp:
                temp = Path(tmp.name)
                with ZipFile(tmp, 'w') as dst:
                    dst.comment = src.comment
                    for info in src.infolist():
                        with dst.open(copy(info), 'w') as output:
                            if info.filename in replacements:
                                output.write(replacements[info.filename])
                            else:
                                with src.open(info) as original:
                                    shutil.copyfileobj(original, output)

                tmp.flush()
                os.fsync(tmp.fileno())
        os.replace(temp, path)
        return True
    finally:
        if temp is not None:
            temp.unlink(missing_ok=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('workbook', type=Path)
    calculation = parser.add_mutually_exclusive_group()
    calculation.add_argument('--calculation-only', action='store_true', help='Apply only the Excel calculation defaults, preserving all sheet formatting')
    calculation.add_argument('--keep-calculation', action='store_true', help='Keep explicitly requested calculation settings while applying formatting')
    parser.add_argument('--font', default='Helvetica Neue', help='Explicit font family, if requested')
    parser.add_argument('--middle', action='store_true', help='Set whole-sheet vertical Middle on newly authored workbooks')
    parser.add_argument('--print-one-wide', action='append', default=[], metavar='SHEET',
                        help='Fit a compact output sheet across one landscape page, with unrestricted height')
    parser.add_argument('--print-repeat-labels', action='append', default=[], metavar='SHEET!B:D',
                        help='Print a wide sheet at full scale and repeat its label columns on continuation pages')
    parser.add_argument('--print-repeat-headers', action='append', default=[], metavar='SHEET!6:7',
                        help='Repeat the table header rows on later printed pages of the same schedule')
    parser.add_argument('--supporting-labels', action='append', type=area_spec, default=[], metavar='SHEET!B6:B7',
                        help='Indent the specified supporting text labels two levels without changing their text')
    parser.add_argument('--time-helpers', action='append', default=[], metavar='SHEET!7:7',
                        help='Collapse a native outline around calculation-only rows just above their visible period header')
    layout["role_arguments"](parser)
    args = parser.parse_args()
    receipt = []
    print('Updated defaults' if set_default_font(args.workbook, args.font, args.middle, args.print_one_wide, args.print_repeat_labels, args.print_repeat_headers, args.supporting_labels, args.time_helpers, covers=args.print_cover, outputs=args.print_output, inputs=args.print_input, supports=args.print_support, receipt=receipt, calculation_only=args.calculation_only, keep_calculation=args.keep_calculation) else 'Defaults already match')
    for note in receipt:
        print(note)

