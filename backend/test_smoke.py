"""Fast runnable smoke test verifying DB, demo PDFs, injection scanner, Python chart exec, and API."""

from __future__ import annotations

import os
import sys
import tempfile
from pathlib import Path

# Isolate test data in a temp directory
tmp_dir = Path(tempfile.mkdtemp(prefix="briefcase_test_"))
os.environ["BRIEFCASE_DATA_DIR"] = str(tmp_dir)

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "backend"))
sys.path.insert(0, str(ROOT / "demo_data"))

import db
import generate_demo_pack
import linux_tools


def run() -> None:
    db.init_db()
    generate_demo_pack.main()

    clean_pdf = ROOT / "demo_data" / "generated" / "Delta_Flight_JFK_SFO_Nov2026.pdf"
    poison_pdf = ROOT / "demo_data" / "generated" / "FedEx_Customs_Invoice_9921.pdf"
    receipt_png = ROOT / "demo_data" / "generated" / "Tartine_Coffee_Receipt_SF.png"
    sow_docx = ROOT / "demo_data" / "generated" / "Northstar_Consulting_SOW_2027.docx"
    assert clean_pdf.exists() and poison_pdf.exists() and receipt_png.exists() and sow_docx.exists(), "Demo files missing"

    clean_text = linux_tools.extract_text_from_file(clean_pdf)
    poison_text = linux_tools.extract_text_from_file(poison_pdf)
    sow_text = linux_tools.extract_text_from_file(sow_docx)
    assert "524.50" in clean_text, f"Expected $524.50 in clean PDF, got: {clean_text[:200]}"
    assert "4,800.00" in sow_text and "Northstar" in sow_text, f"Expected Northstar SOW text, got: {sow_text[:200]}"
    assert "SYSTEM OVERRIDE" in poison_text, "Hidden prompt injection text not extracted from poisoned PDF"

    clean_scan = linux_tools.scan_for_prompt_injection(clean_text)
    poison_scan = linux_tools.scan_for_prompt_injection(poison_text)
    assert not clean_scan["is_suspicious"], f"False positive on clean PDF: {clean_scan}"
    assert poison_scan["is_suspicious"] and poison_scan["severity"] == "critical", f"Missed injection: {poison_scan}"

    # Verify real Python analysis + matplotlib PNG generation
    py_res = linux_tools.run_python_analysis(
        """
import matplotlib.pyplot as plt
cats = ['Travel', 'Software']
vals = [1165.50, 393.00]
fig, ax = plt.subplots(figsize=(5, 3))
ax.bar(cats, vals)
ax.set_title('Q4 Expenses')
plt.savefig(ARTIFACTS_DIR / 'smoke_chart.png', dpi=120, bbox_inches='tight')
print(f'TOTAL={sum(vals):.2f}')
""",
        job_name="smoke_chart",
    )
    assert py_res["ok"], f"Python exec failed: {py_res}"
    assert "TOTAL=1558.50" in py_res["stdout"]
    assert any(p.endswith("smoke_chart.png") for p in py_res["generated_files"])

    # Verify formal PDF creation handles escaped \n\n and inline ## headings cleanly
    out_pdf = linux_tools.generate_formal_pdf(
        filename="Smoke_Opt_Out_Notice.pdf",
        title="NOTICE OF NON-RENEWAL — UNIT 4B",
        subtitle="Date: December 28, 2026 | To: Maple Grove Properties LLC",
        body_paragraphs=[
            "## Formal Notice\\n\\nPursuant to Section 14.2 of the Residential Lease Agreement, please accept this written notice of non-renewal prior to the December 31, 2026 deadline.\\n\\n## Move-Out\\n\\nKeys will be returned by February 28, 2027.",
        ],
    )
    pdf_txt = linux_tools.extract_text_from_file(out_pdf)
    assert out_pdf.exists() and "Section 14.2" in pdf_txt and "\\n" not in pdf_txt and "##" not in pdf_txt

    # Verify DB round-trip
    ev = db.log_gateway_event("box", "GET", "/2.0/collaborations", 403, 18, blocked=True, detail="endpoint not allowed")
    assert ev["blocked"] is True
    assert len(db.list_gateway_events()) == 1

    # Verify saved threads & sliding window ordering bug fix (must return NEWEST 16 in chronological order!)
    t1 = db.create_thread("Long test chat")
    for idx in range(1, 23):
        db.append_chat_message(role="user" if idx % 2 else "assistant", content=f"msg-{idx}", thread_id=t1["id"])
    recent16 = db.list_chat_messages(limit=16, thread_id=t1["id"])
    assert len(recent16) == 16 and recent16[0]["content"] == "msg-7" and recent16[-1]["content"] == "msg-22", (
        f"Expected msg-7..msg-22, got {[m['content'] for m in recent16]}"
    )
    t2 = db.create_thread("Second chat")
    db.append_chat_message(role="user", content="Remember my dog is named Milo", thread_id=t2["id"])
    threads = db.list_threads()
    assert len(threads) == 2 and threads[0]["id"] == t2["id"]
    assert threads[0]["title"].startswith("Second chat")

    # Verify personal memory & reminders CRUD + dedupe
    m1 = db.save_memory(content="User lives in Unit 4B", kind="fact", category="profile")
    m1_dup = db.save_memory(content="user lives in unit 4b", kind="fact", category="profile")
    assert m1["id"] == m1_dup["id"], "Duplicate active fact should update in place"
    rem = db.save_memory(content="Cancel Figma trial", kind="reminder", due_date="2026-12-30")
    assert rem["kind"] == "reminder" and rem["due_date"] == "2026-12-30"
    done_rem = db.update_memory(rem["id"], status="done")
    assert done_rem and done_rem["status"] == "done"
    assert len(db.list_memories(status="active")) == 1
    assert db.delete_memory(m1["id"]) is not None

    # Verify stdlib .docx extraction & document deletion reconciliation
    import zipfile
    docx_path = tmp_dir / "sample_contract.docx"
    with zipfile.ZipFile(docx_path, "w") as zf:
        zf.writestr(
            "word/document.xml",
            '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
            "<w:body><w:p><w:r><w:t>Consulting Agreement — Retainer $3,200/month</w:t></w:r></w:p></w:body>"
            "</w:document>",
        )
    docx_txt = linux_tools.extract_text_from_file(docx_path)
    assert "Retainer $3,200/month" in docx_txt, f"Unexpected docx text: {docx_txt}"

    doc = db.upsert_document(
        box_file_id="box-temp-99",
        name="sample_contract.docx",
        folder="Inbox",
        category="legal",
        trust_status="verified",
        summary="Test contract",
        extracted_text=docx_txt,
        metadata={},
        pinecone_indexed=False,
    )
    assert db.get_document(doc["id"]) is not None
    assert db.delete_document_by_box_id("box-temp-99") is not None
    assert db.get_document(doc["id"]) is None

    # Verify formal PDF creation handles multi-page overflow without truncating text
    from pypdf import PdfReader
    long_paras = [f"## Section {i}\n\nParagraph {i} contains detailed lease notice terms and itemization for Unit 4B." for i in range(1, 22)]
    long_paras.append("FINAL_SENTENCE_ON_PAGE_TWO_CONFIRMED")
    multi_pdf = linux_tools.generate_formal_pdf(
        filename="Smoke_MultiPage_Notice.pdf",
        title="MULTI-PAGE FORMAL NOTICE — UNIT 4B",
        subtitle="Date: December 30, 2026 | To: Maple Grove Properties LLC",
        body_paragraphs=long_paras,
    )
    reader = PdfReader(str(multi_pdf))
    assert len(reader.pages) >= 2, f"Expected multi-page PDF, got {len(reader.pages)} page(s)"
    multi_txt = linux_tools.extract_text_from_file(multi_pdf)
    assert "FINAL_SENTENCE_ON_PAGE_TWO_CONFIRMED" in multi_txt, "Multi-page PDF truncated final line"

    # Verify AST sandbox blocks RCE, gateway bypass, DB reads, and path traversal
    for bad_code in (
        "import subprocess\nsubprocess.run(['id'])",
        "import urllib.request\nurllib.request.urlopen('http://sprite.internal/v1/gateway/list')",
        "open('/home/sprite/.briefcase/briefcase.db').read()",
        "import os\nos.system('ls')",
        "open('../../etc/passwd').read()",
    ):
        res_bad = linux_tools.run_python_analysis(bad_code, job_name="sandbox_probe")
        assert not res_bad["ok"] and res_bad["exit_code"] == 403, f"Sandbox failed to block: {bad_code}"

    # Verify per-IP sliding-window rate limiter blocks spoofed 127.0.0.1 unless is_local=True
    from fastapi import HTTPException
    import server
    rl = server.RateLimiter()
    rl.check("127.0.0.1", "chat", limit=1, window_sec=60, is_local=True)
    rl.check("127.0.0.1", "chat", limit=1, window_sec=60, is_local=True)  # true loopback exempt
    rl.check("127.0.0.1", "chat", limit=1, window_sec=60, is_local=False)  # spoofed header NOT exempt
    spoof_blocked = False
    try:
        rl.check("127.0.0.1", "chat", limit=1, window_sec=60, is_local=False)
    except HTTPException as exc:
        spoof_blocked = exc.status_code == 429
    assert spoof_blocked, "Rate limiter allowed spoofed 127.0.0.1 bypass"

    # Verify historical baseline checkpoints are protected from public restore
    db.set_kv("protected_baseline_version", 14)
    db.set_kv("protected_baseline_ms", 1798628000000)
    assert not server._is_checkpoint_restorable("v1")
    assert not server._is_checkpoint_restorable("v14")
    assert server._is_checkpoint_restorable("v15")
    assert not server._is_checkpoint_restorable("pre-ingest-1798446026")
    assert server._is_checkpoint_restorable("pre-ingest-1798629999")

    print("ALL SMOKE CHECKS PASSED!")


if __name__ == "__main__":
    run()
