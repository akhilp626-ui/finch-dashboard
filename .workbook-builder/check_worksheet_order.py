"""Check worksheet element order and error-cell caches in a saved XLSX.

Uses the CT_Worksheet sequence from ISO/IEC 29500 (ECMA-376 parts 1 and 4).
Checks known direct children in Strict and Transitional worksheet namespaces.
Nested compatibility branches, extension contents, element counts and other
part schemas are outside this targeted check. The workbook is read-only.
"""
import argparse
from pathlib import Path
import re
import sys
from xml.etree import ElementTree as ET
from xml.parsers import expat
from zipfile import BadZipFile, ZipFile
from zlib import error as DecompressionError


ORDER = """sheetPr dimension sheetViews sheetFormatPr cols sheetData sheetCalcPr
sheetProtection protectedRanges scenarios autoFilter sortState dataConsolidate
customSheetViews mergeCells phoneticPr conditionalFormatting dataValidations
hyperlinks printOptions pageMargins pageSetup headerFooter rowBreaks colBreaks
customProperties cellWatches ignoredErrors smartTags drawing legacyDrawing
legacyDrawingHF drawingHF picture oleObjects controls webPublishItems tableParts
extLst""".split()
RANK = {name: i for i, name in enumerate(ORDER)}
SHEET_NAMESPACES = {
    "http://schemas.openxmlformats.org/spreadsheetml/2006/main",
    "http://purl.oclc.org/ooxml/spreadsheetml/main",
}
CONTENT_TYPES = "{http://schemas.openxmlformats.org/package/2006/content-types}"
SHEET_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"
CHART_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.chartsheet+xml"
# Error codes are compact tokens such as #DIV/0!, #N/A or #NAME?.
# A runtime diagnostic sentence is never a valid Excel error value.
ERROR_TOKEN = re.compile(r"#[A-Z][A-Z0-9_./]*[!?]?")


def check_part(stream):
    # Expat streams large cell grids without retaining them in memory.
    depth = 0
    sheet_ns = None
    previous = None
    error_cell = None
    value_chunks = None
    errors = []
    def start(tag, attrs):
        nonlocal depth, sheet_ns, previous, error_cell, value_chunks
        namespace, _, name = tag.rpartition("}")
        if depth == 0:
            if name != "worksheet" or namespace not in SHEET_NAMESPACES:
                raise ValueError("expected a Strict or Transitional worksheet root")
            sheet_ns = namespace
        elif depth == 1 and namespace == sheet_ns and name in RANK:
            if previous is not None and RANK[name] < RANK[previous]:
                errors.append(f"{name} must precede {previous}")
            else:
                previous = name
        elif depth == 3 and namespace == sheet_ns and name == "c" and attrs.get("t") == "e":
            error_cell = attrs.get("r", "(unaddressed cell)")
        elif depth == 4 and error_cell and namespace == sheet_ns and name == "v":
            value_chunks = []
        depth += 1
    def characters(text):
        if value_chunks is not None:
            value_chunks.append(text)
    def end(tag):
        nonlocal depth, error_cell, value_chunks
        depth -= 1
        if depth == 4 and value_chunks is not None:
            if not ERROR_TOKEN.fullmatch("".join(value_chunks)):
                errors.append(f"{error_cell} has an invalid cached Excel error value")
            value_chunks = None
        elif depth == 3:
            error_cell = None
    parser = expat.ParserCreate(namespace_separator="}")
    parser.StartElementHandler = start
    parser.CharacterDataHandler = characters
    parser.EndElementHandler = end
    parser.ParseFile(stream)
    return errors


def check_workbook(path):
    with ZipFile(path) as book:
        types = ET.fromstring(book.read("[Content_Types].xml"))
        if types.tag != CONTENT_TYPES + "Types":
            raise ValueError("invalid package content types")
        overrides = {e.attrib["PartName"].lstrip("/"): e.attrib["ContentType"]
                     for e in types.findall(CONTENT_TYPES + "Override")}
        defaults = {e.attrib["Extension"].lower(): e.attrib["ContentType"]
                    for e in types.findall(CONTENT_TYPES + "Default")}
        names = set(book.namelist()) - {"[Content_Types].xml"}
        sheets = sorted(name for name in names | overrides.keys()
                        if overrides.get(name, defaults.get(name.rpartition(".")[2].lower())) == SHEET_TYPE)
        if not sheets and CHART_TYPE not in overrides.values() and CHART_TYPE not in defaults.values():
            raise ValueError("no worksheet or chart sheet declared")
        problems = []
        for sheet in sheets:
            try:
                with book.open(sheet) as stream:
                    for issue in check_part(stream):
                        problems.append(f"{sheet}: {issue}")
            except (expat.ExpatError, ValueError, KeyError) as exc:
                raise ValueError(f"{sheet}: {exc}") from exc
    return len(sheets), problems


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("workbook", type=Path)
    args = parser.parse_args()
    try:
        count, problems = check_workbook(args.workbook)
    except (OSError, BadZipFile, KeyError, ValueError, ET.ParseError, RuntimeError, LookupError, DecompressionError, EOFError) as exc:
        print(f"Cannot check {args.workbook}: {exc}", file=sys.stderr)
        return 2
    if problems:
        print("\n".join(problems), file=sys.stderr)
        return 1
    print(f"Worksheet order and error-cache checks passed ({count} worksheet parts checked).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
