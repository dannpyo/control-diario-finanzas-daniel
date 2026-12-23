"""V2.5.3 upgrade, financial reconciliation and offline mobile UI with fictional data."""
import argparse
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
from browser_v24 import UpgradeHandler, asset_list, check_layout
from browser_wallet import finance_export, private_export

BASELINE = "b2de5aa"


def run(browser, url, site, output):
    ctx = browser.new_context(viewport={"width": 390, "height": 850}, is_mobile=True, has_touch=True)
    page = ctx.new_page()
    page.clock.set_fixed_time(datetime(2026, 12, 9, 18, tzinfo=timezone.utc))
    page.on("dialog", lambda dialog: dialog.accept())
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(url)
    wait_for(page, "navigator.serviceWorker.controller !== null")

    book = json.loads((ROOT / "demo.json").read_text())
    book["metadata"]["cutoffDate"] = "2026-12-01"
    book["accounts"] += [{"id": "cash", "name": "Caja ficticia", "openingBalance": 20000}]
    book["incomes"]["fixed"] = [{"id": "salary", "name": "MSPBS vínculo 1", "accountId": "demo",
                                 "institution": "MSPBS", "payouts": [{"day": 25, "amount": 300000}]}]
    book["incomes"]["scheduled"] = [{"id": "ambiguous", "name": "Cobro por confirmar", "institution": "MSPBS",
                                     "date": "2026-12-25", "amount": 300000}]
    book["transactions"] = [
        {"id": "void", "type": "expense", "description": "Gasto ficticio anulado",
         "accountId": "demo", "date": "2026-12-02", "voided": True, "amount": 12000},
        {"id": "transfer", "type": "transfer", "description": "Transferencia de ejemplo",
         "accountId": "demo", "toAccountId": "cash", "date": "2026-12-02", "amount": 18000},
        {"id": "meal", "type": "expense", "description": "Almuerzo ficticio",
         "accountId": "demo", "budgetId": "meals", "date": "2026-12-09", "amount": 15000}
    ]
    book["budgets"] = [{"id": "meals", "name": "Alimentación", "amount": 60000,
                        "period": "2026-12", "spendingClass": "daily"}]
    upload(page, "#import", book)
    balance(page, 1005000)
    baseline = finance_export(page)
    promotions = private_export(page)

    for name in asset_list():
        shutil.copy(ROOT / name, site / name)
    page.evaluate("async () => (await navigator.serviceWorker.ready).update()")
    wait_for(page, "caches.keys().then(keys=>keys.some(k=>k.endsWith(':23'))&&!keys.some(k=>k.endsWith(':18')))")
    ctx.set_offline(True)
    page.reload()
    balance(page, 1005000)
    expect(page.locator("header")).to_contain_text("V2.6.0")
    assert finance_export(page)["transactions"] == baseline["transactions"]
    assert private_export(page) == promotions

    click(page, "tab", "Más")
    click(page, "expected")
    expect(page.locator("main")).to_contain_text("Requiere conciliación")
    click(page, "income-review", "ambiguous")
    expect(page.locator("#modal")).to_contain_text("Conciliar")
    page.locator("#close").click()

    click(page, "tab", "Más")
    click(page, "calendar")
    page.get_by_text("Proyección de liquidez", exact=True).tap()
    expect(page.locator("main")).to_contain_text("Proyección pendiente de conciliación")
    click(page, "projection", "365")
    page.get_by_text("Proyección de liquidez", exact=True).tap()
    expect(page.locator("main")).to_contain_text("2026-12 · parcial")
    page.locator("summary").filter(has_text="2026-12 · parcial").tap()
    expect(page.locator("main")).to_contain_text("Saldo bancario al cierre")
    page.get_by_text("Saldo previsto al cierre de cada mes o periodo", exact=True).scroll_into_view_if_needed()
    if output:
        page.screenshot(path=output / "proyeccion-clara.png")

    click(page, "tab", "Movimientos")
    expect(page.locator("main")).not_to_contain_text("Gasto ficticio anulado")
    click(page, "history-state", "void")
    expect(page.locator("main")).to_contain_text("Gasto ficticio anulado")
    click(page, "history-state", "active")
    click(page, "history-type", "transfer")
    expect(page.locator("main")).to_contain_text("Cuenta de ejemplo ⇄ Caja ficticia")

    click(page, "tab", "Inicio")
    click(page, "spending-details")
    page.locator("#modal [data-act=daily-plan]").click()
    page.locator("#f-ideal").fill("60000")
    page.locator("#f-max").fill("80000")
    page.get_by_text("Consumo ya contemplado", exact=True).tap()
    page.locator("#daily-now").tap()
    page.locator("#submit").click()
    expect(page.locator("#daily-plan-preview")).to_contain_text("15.000")
    submit(page)
    saved = finance_export(page)
    assert saved["transactions"] == baseline["transactions"]
    assert saved["planning"]["dailyBudgets"]["2026-12"]["baselineMovements"] == [{"id": "meal", "amount": 15000}]

    for width in (320, 390):
        page.set_viewport_size({"width": width, "height": 850})
        click(page, "tab", "Inicio")
        for mode in ("light", "dark"):
            if page.locator("body").evaluate("(el) => el.classList.contains('dark')") != (mode == "dark"):
                page.locator("#theme").tap()
            check_layout(page, "Inicio " + mode, width)
            if output and width == 320 and mode == "dark":
                page.evaluate("window.scrollTo(0,0)")
                page.screenshot(path=output / "inicio-oscuro-320.png")
    assert not errors, errors
    ctx.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    if args.output:
        args.output.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as directory, sync_playwright() as driver:
        root = Path(directory)
        site = root / "control-diario-finanzas-daniel"
        site.mkdir()
        for name in asset_list(BASELINE):
            (site / name).write_bytes(subprocess.check_output(["git", "show", f"{BASELINE}:{name}"], cwd=ROOT))
        with ThreadingHTTPServer(("127.0.0.1", 0), partial(UpgradeHandler, directory=root)) as server:
            Thread(target=server.serve_forever, daemon=True).start()
            browser = driver.chromium.launch(executable_path=shutil.which("chromium"))
            try:
                run(browser, f"http://127.0.0.1:{server.server_port}/{site.name}/", site, args.output)
            finally:
                browser.close()
                server.shutdown()
    print("V2.6: actualización real de PWA, conciliación, proyección, historial y planificación verificados offline.")
