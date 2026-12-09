"""Independent standard-library reader for the synthetic Chromium-exported CI fixture."""
import hashlib
import json
import sys
import zipfile

with zipfile.ZipFile(sys.argv[1]) as archive:
    assert archive.testzip() is None
    entries = archive.infolist()
    assert len(entries) == 2
    assert all(e.compress_type == zipfile.ZIP_STORED for e in entries)
    manifest = json.loads(archive.read("manifest.json"))
    assert manifest["format"] == "resiflow" and manifest["version"] == 1
    assert len(manifest["blobs"]) == 1
    blob = manifest["blobs"][0]
    data = archive.read("pdf/" + blob["hash"] + ".pdf")
    assert len(data) == blob["size"]
    assert hashlib.sha256(data).hexdigest() == blob["hash"]
    assert data.startswith(b"%PDF-")
    workspace = manifest["workspace"]
    assert workspace["snapshot"]["revision"] == 2
    assert workspace["snapshot"]["batches"][0]["documents"][0]["pageCount"] == 2
    assert hashlib.sha256(json.dumps(workspace, ensure_ascii=False, separators=(",", ":")).encode()).hexdigest() == manifest["workspaceHash"]
print("Standard Python ZIP reader: synthetic Chromium export, binary and metadata hashes verified.")
