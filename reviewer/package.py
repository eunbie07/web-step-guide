from hashlib import sha256
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED
import json

root = Path(__file__).resolve().parents[1] / "output"
root.mkdir(exist_ok=True)
extension = root.parent / "dist"
version = json.loads((extension / "manifest.json").read_text())["version"]
name = f"web-step-guide-{version}"
archive = root / f"{name}.zip"
inputs = Path(__file__).resolve().parent / "extension"
relative_files = {path.relative_to(inputs) for path in inputs.rglob("*")
                  if path.is_file() and not any(part.startswith(".") for part in path.relative_to(inputs).parts)}
relative_files.update(map(Path, ["content.js", "panel.js", "guide-icons.svg", "highlight.css", "ask/firebase-local.js"]))
files = [extension / relative for relative in sorted(relative_files)]
with ZipFile(archive, "w") as bundle:
    for path in files:
        assert not path.is_symlink()
        relative = path.relative_to(extension).as_posix()
        assert path.suffix.lower() in {".mjs", ".js", ".html", ".css", ".svg", ".md", ".txt", ".json", ".wasm", ".onnx"}
        assert path.name != "firebase.local.json"
        info = ZipInfo(name + "/" + relative, (2026, 11, 30, 0, 0, 0))
        info.external_attr = 0o100644 << 16
        bundle.writestr(info, path.read_bytes(), compress_type=ZIP_DEFLATED, compresslevel=6)
with ZipFile(archive) as bundle:
    assert bundle.testzip() is None
    for path in files:
        assert bundle.read(name + "/" + path.relative_to(extension).as_posix()) == path.read_bytes()
checksum = sha256(archive.read_bytes()).hexdigest()
(root / (archive.name + ".sha256")).write_text(f"{checksum}  {archive.name}\n")
print(f"{archive.name}  {archive.stat().st_size} bytes  {checksum}")
