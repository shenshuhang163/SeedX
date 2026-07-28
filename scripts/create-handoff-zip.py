#!/usr/bin/env python3
import pathlib
import sys
import zipfile


def main() -> None:
    if len(sys.argv) != 3:
        raise SystemExit("usage: create-handoff-zip.py <source-directory> <output.zip>")

    source = pathlib.Path(sys.argv[1]).resolve()
    output = pathlib.Path(sys.argv[2]).resolve()
    if not source.is_dir():
        raise SystemExit(f"source directory does not exist: {source}")

    with zipfile.ZipFile(output, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
        for file in sorted(path for path in source.rglob("*") if path.is_file()):
            archive.write(file, pathlib.Path(source.name) / file.relative_to(source))

    with zipfile.ZipFile(output) as archive:
        archive.testzip()
        for entry in archive.infolist():
            if any(ord(char) > 127 for char in entry.filename) and not entry.flag_bits & 0x800:
                raise SystemExit(f"UTF-8 filename flag missing: {entry.filename}")


if __name__ == "__main__":
    main()
