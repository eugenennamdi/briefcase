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

    print("ALL SMOKE CHECKS PASSED!")


if __name__ == "__main__":
    run()
