"""Upgrade, import/export and reconcile a copy of the public V2.6 example."""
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
from browser_wallet import finance_export, private_export


def run(page, url, site):
    page.clock.set_fixed_time(datetime(2026, 12, 9, 18, tzinfo=timezone.utc))
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    confirm_annulment = True
    page.on("dialog", lambda dialog: dialog.dismiss() if not confirm_annulment and "Confirmás la anulación" in dialog.message
            else dialog.accept())
    page.goto(url)
    wait_for(page, "navigator.serviceWorker.controller !== null")
    book = json.loads((ROOT / "demo.json").read_text())
    book["metadata"]["cutoffDate"] = "2026-12-01"
    book["incomes"]["fixed"] = [{"id": "ips", "name": "IPS", "accountId": "demo", "payouts": [
        {"day": 5, "amount": 100000}, {"day": 25, "amount": 200000}]}]
    book["incomes"]["scheduled"] = [
        {"id": "advance-old", "name": "Anticipo IPS", "amount": 100000, "date": "2026-12-05", "status": "received"},
        {"id": "balance-old", "name": "Saldo IPS", "amount": 0, "date": "2026-12-26", "accountId": "demo"},
        {"id": "bonus", "name": "Aguinaldo ficticio", "amount": 30000, "date": "2026-12-20"},
    ]
    receipt = {"id": "bank", "type": "income", "description": "Anticipo ficticio", "accountId": "demo",
               "amount": 100000, "date": "2026-12-05", "incomeId": "ips:2026-12:0"}
    book["transactions"] = [receipt, dict(receipt, id="dup", incomeId="advance-old", date="2026-12-06", reference="Referencia de prueba"),
                            dict(receipt, id="partial", amount=25000, date="2026-12-08", incomeId=None)]
    upload(page, "#import", book)
    balance(page, 1225000)
    old = finance_export(page)
    catalog = private_export(page)
    for name in asset_list():
        shutil.copy(ROOT / name, site / name)
    page.evaluate("async () => (await navigator.serviceWorker.ready).update()")
    wait_for(page, "caches.keys().then(keys=>keys.some(k=>k.endsWith(':22'))&&!keys.some(k=>k.endsWith(':21')))")
    page.context.set_offline(True)
    page.reload()
    balance(page, 1225000)
    assert finance_export(page)["transactions"] == old["transactions"]
    assert private_export(page) == catalog

    click(page, "tab", "Más")
    click(page, "expected")
    expect(page.locator('[data-act="plan-income"][data-id="income:ips-anticipo:2026-12"]')).to_have_count(1)
    expect(page.locator('[data-act="plan-income"][data-id="income:ips-saldo:2026-12"]')).to_have_count(1)
    expect(page.locator('[data-act="plan-income"][data-id="bonus"]')).to_have_count(1)
    balance_row = page.locator("main .row").filter(has_text="26/12/2026")
    expect(balance_row).to_contain_text("Saldo IPS")
    expect(balance_row).to_contain_text("200.000")
    expect(balance_row).to_contain_text("Cuenta de ejemplo")

    click(page, "income-link", "income:ips-saldo:2026-12")
    page.locator("#f-movement").select_option("partial")
    submit(page)
    click(page, "tab", "Inicio")
    balance(page, 1225000)
    linked = finance_export(page)
    assert linked["transactions"][2]["incomeId"] == "income:ips-saldo:2026-12"

    page.clock.set_fixed_time(datetime(2027, 1, 1, 18, tzinfo=timezone.utc))
    page.reload()
    click(page, "tab", "Más")
    click(page, "expected")
    click(page, "income-filter", "review")
    expect(page.locator("main")).to_contain_text("Posible cobro duplicado")
    expect(page.locator("main")).to_contain_text("05/12/2026")
    expect(page.locator("main")).to_contain_text("06/12/2026")
    expect(page.locator("main")).to_contain_text("100.000")
    expect(page.locator("main")).to_contain_text("Cuenta de ejemplo")
    page.get_by_role("button", name="Revisar cobros duplicados").click()
    expect(page.locator("#modal")).to_contain_text("Cuenta de ejemplo")
    page.locator("#f-decision").select_option("first")
    confirm_annulment = False
    page.locator("#submit").click()
    expect(page.locator("#modal")).to_be_visible()
    expect(page.get_by_role("button", name="Revisar cobros duplicados")).to_have_count(1)
    confirm_annulment = True
    submit(page)
    expect(page.get_by_role("button", name="Revisar cobros duplicados")).to_have_count(0)
    click(page, "tab", "Inicio")
    balance(page, 1125000)
    corrected = finance_export(page)
    assert corrected["transactions"][0] == receipt
    assert len(corrected["transactions"]) == 3 and corrected["transactions"][1]["voided"]
    assert corrected["transactions"][1]["duplicateOf"] == "bank"
    assert corrected["transactions"][2] == linked["transactions"][2]
    upload(page, "#import", corrected)
    expect(page.locator("#import")).to_have_js_property("value", "")
    assert finance_export(page) == corrected

    page.clock.set_fixed_time(datetime(2027, 1, 1, 18, tzinfo=timezone.utc))
    page.reload()
    click(page, "tab", "Más")
    click(page, "expected")
    expect(page.locator('[data-act="plan-income"][data-id="income:ips-anticipo:2027-01"]')).to_have_count(1)
    expect(page.locator('[data-act="plan-income"][data-id="income:ips-saldo:2027-01"]')).to_have_count(1)
    assert finance_export(page)["transactions"] == corrected["transactions"]
    assert errors == [], errors


if __name__ == "__main__":
    baseline = "9dabd46"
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
    print("PWA V2.6: migración, alias, anulación confirmada y reimportación offline sin duplicar.")
