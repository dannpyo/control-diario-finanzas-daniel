"""Verify separate loan payments and reconciliation of a previously posted salary."""
import json
import shutil
import subprocess
import tempfile
from datetime import datetime, timezone
from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from playwright.sync_api import expect, sync_playwright

from browser_smoke import ROOT, balance, click, submit, upload, wait_for
from browser_v24 import UpgradeHandler, asset_list
from browser_wallet import finance_export


def run(page, url, site):
    page.clock.set_fixed_time(datetime(2026, 12, 12, 18, tzinfo=timezone.utc))
    page.on("dialog", lambda dialog: dialog.accept())
    page.goto(url)
    wait_for(page, "navigator.serviceWorker.controller !== null")
    book = json.loads((ROOT / "demo.json").read_text())
    book["metadata"]["cutoffDate"] = "2026-12-01"
    book["incomes"]["fixed"] = [{"id": "mspbs-ficticio", "name": "MSPBS vínculo 1", "accountId": "demo",
                                 "payouts": [{"day": 12, "amount": 90000}]}]
    book["loans"] = [
        {"id": "loan-a", "name": "Préstamo BNF ficticio A", "collectionMode": "salary_withheld_at_credit",
         "salaryIncomeInstitution": "MSPBS", "paymentSchedule": [{"id": "fee-a", "dueDate": "2026-12-14", "amount": 20000}]},
        {"id": "loan-b", "name": "Préstamo BNF ficticio B",
         "paymentSchedule": [{"id": "fee-b", "dueDate": "2026-12-15", "amount": 15000}]}
    ]
    book["transactions"] = [{"id": "posted-net", "type": "income", "date": "2026-12-12", "accountId": "demo",
                             "description": "Acreditación neta ficticia", "amount": 70000}]
    upload(page, "#import", book)
    balance(page, 1070000)
    baseline = finance_export(page)

    for name in asset_list():
        shutil.copy(ROOT / name, site / name)
    page.evaluate("async () => (await navigator.serviceWorker.ready).update()")
    wait_for(page, "caches.keys().then(keys=>keys.some(k=>k.endsWith(':24'))&&!keys.some(k=>k.endsWith(':22')))")
    page.context.set_offline(True)
    page.reload()
    balance(page, 1070000)
    assert finance_export(page)["transactions"] == baseline["transactions"]

    click(page, "tab", "Obligaciones")
    click(page, "pay", "fee-b")
    submit(page)
    click(page, "tab", "Inicio")
    balance(page, 1055000)
    click(page, "tab", "Más")
    click(page, "expected")
    click(page, "salary", "income:mspbs-vinculo-1:2026-12")
    page.locator("#f-existing").select_option("posted-net")
    expect(page.locator("#f-amount")).to_have_value("70000")
    page.get_by_label("Préstamo BNF ficticio A", exact=False).check()
    expect(page.get_by_label("Préstamo BNF ficticio B", exact=False)).to_have_count(0)
    submit(page)
    expect(page.locator("main")).to_contain_text("Descuentos confirmados")
    click(page, "tab", "Inicio")
    balance(page, 1055000)
    saved = finance_export(page)
    assert saved["loans"] == baseline["loans"]
    assert [t["amount"] for t in saved["transactions"]] == [90000, 15000, 20000]
    assert saved["transactions"][0]["id"] == "posted-net"
    assert saved["transactions"][0]["salaryReconciliation"]["amount"] == 70000
    assert saved["transactions"][0]["incomeId"] == "income:mspbs-vinculo-1:2026-12"
    assert [t["obligationId"] for t in saved["transactions"][1:]] == ["fee-b", "fee-a"]
    page.reload()
    assert finance_export(page) == saved


if __name__ == "__main__":
    baseline = "3c9e80d"
    with tempfile.TemporaryDirectory() as directory, sync_playwright() as driver:
        root = Path(directory)
        site = root / "control-diario-finanzas-daniel"
        site.mkdir()
        for name in asset_list(baseline):
            (site / name).write_bytes(subprocess.check_output(["git", "show", f"{baseline}:{name}"], cwd=ROOT))
        with ThreadingHTTPServer(("127.0.0.1", 0), partial(UpgradeHandler, directory=root)) as server:
            Thread(target=server.serve_forever, daemon=True).start()
            browser = driver.chromium.launch(executable_path=shutil.which("chromium"))
            try:
                page = browser.new_page(viewport={"width": 390, "height": 850}, is_mobile=True, has_touch=True)
                run(page, f"http://127.0.0.1:{server.server_port}/{site.name}/", site)
            finally:
                browser.close()
                server.shutdown()
    print("Préstamos y MSPBS: actualización offline, pago manual y conciliación sin doble descuento verificados.")
