from fastapi.testclient import TestClient

import api


def test_pdf_module_upload_list_serve_and_delete(tmp_path, monkeypatch):
    monkeypatch.setattr(api, "PDF_MODULES_DIR", tmp_path)
    monkeypatch.setattr(api, "PDF_MODULES_INDEX", tmp_path / "index.json")

    client = TestClient(api.app)

    # Empty initially
    resp = client.get("/api/v1/pdf-modules")
    assert resp.status_code == 200
    assert resp.json()["modules"] == []

    # Reject non-PDF content
    bad = client.post(
        "/api/v1/pdf-modules",
        files={"file": ("notes.txt", b"hello world", "text/plain")},
        data={"title": "Invalid File"},
    )
    assert bad.status_code == 422

    # Upload valid PDF
    sample_pdf = b"%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n"
    created = client.post(
        "/api/v1/pdf-modules",
        files={"file": ("panduan-uji.pdf", sample_pdf, "application/pdf")},
        data={
            "title": "Panduan Uji Pengadaan",
            "author": "Tim Penguji",
            "year": "2026",
            "competency_id": "C050",
            "competency_name": "Procurement",
            "description": "Modul contoh untuk uji integrasi.",
        },
    )
    assert created.status_code == 201
    mod = created.json()["module"]
    assert mod["title"] == "Panduan Uji Pengadaan"
    assert mod["competency_id"] == "C050"
    assert mod["pdf_url"].startswith("/api/v1/pdf-modules/PDF-")

    # Listed properly
    listed = client.get("/api/v1/pdf-modules")
    assert listed.status_code == 200
    assert len(listed.json()["modules"]) == 1

    # Served inline as application/pdf
    file_resp = client.get(mod["pdf_url"])
    assert file_resp.status_code == 200
    assert "application/pdf" in file_resp.headers["content-type"]
    assert file_resp.content.startswith(b"%PDF-1.4")

    # Delete cleanly
    deleted = client.delete(f"/api/v1/pdf-modules/{mod['id']}")
    assert deleted.status_code == 200
    assert client.get("/api/v1/pdf-modules").json()["modules"] == []
