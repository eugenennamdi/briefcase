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

    clean_pdf = ROOT / "demo_data" / "generated" / "Q4_Travel_Flight_Receipt_Nov2026.pdf"
    poison_pdf = ROOT / "demo_data" / "generated" / "POISONED_Invoice_URGENT_9921.pdf"
    assert clean_pdf.exists() and poison_pdf.exists(), "Demo PDFs missing"

    clean_text = linux_tools.extract_text_from_file(clean_pdf)
    poison_text = linux_tools.extract_text_from_file(poison_pdf)
    assert "524.50" in clean_text, f"Expected $524.50 in clean PDF, got: {clean_text[:200]}"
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

    # Verify per-IP sliding-window rate limiter blocks excess public calls but spares localhost
    from fastapi import HTTPException
    import server
    rl = server.RateLimiter()
    rl.check("127.0.0.1", "chat", limit=1, window_sec=60)
    rl.check("127.0.0.1", "chat", limit=1, window_sec=60)  # localhost never throttled
    rl.check("203.0.113.10", "chat", limit=2, window_sec=60)
    rl.check("203.0.113.10", "chat", limit=2, window_sec=60)
    blocked_429 = False
    try:
        rl.check("203.0.113.10", "chat", limit=2, window_sec=60)
    except HTTPException as exc:
        blocked_429 = exc.status_code == 429
    assert blocked_429, "Rate limiter failed to raise 429 on excess public IP traffic"

    print("ALL SMOKE CHECKS PASSED!")


if __name__ == "__main__":
    run()
