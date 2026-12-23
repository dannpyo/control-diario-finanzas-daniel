"""Exercise explicit replanning and the essential floor in the offline PWA."""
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
from browser_wallet import finance_export


def run(page, url, site):
    page.clock.set_fixed_time(datetime(2026, 12, 9, 18, tzinfo=timezone.utc))
    page.on("dialog", lambda dialog: dialog.accept())
    page.goto(url)
    wait_for(page, "navigator.serviceWorker.controller !== null")
    book = json.loads((ROOT / "demo.json").read_text())
    book["metadata"]["cutoffDate"] = "2026-12-01"
    book["budgets"] = [
        {"id": "food", "name": "Alimentación", "period": "2026-12", "amount": 6000, "maxAmount": 8000, "protected": True},
        {"id": "special", "name": "Gasto especial ficticio", "period": "2026-12", "amount": 1000, "maxAmount": 1000}
    ]
    book["incomes"]["scheduled"] = [{"id": "expected-pay", "name": "Cobro ficticio", "date": "2026-12-14",
                                     "amount": 50000, "accountId": "demo"}]
    book["transactions"] = [
        {"id": "food-initial", "type": "expense", "amount": 10000, "date": "2026-12-09", "accountId": "demo", "budgetId": "food"},
        {"id": "special-initial", "type": "expense", "amount": 1500, "date": "2026-12-09", "accountId": "demo", "budgetId": "special"}
    ]
    upload(page, "#import", book)
    balance(page, 988500)
    original = finance_export(page)
    for name in asset_list():
        shutil.copy(ROOT / name, site / name)
    page.evaluate("async () => (await navigator.serviceWorker.ready).update()")
    wait_for(page, "caches.keys().then(keys=>keys.some(k=>k.endsWith(':25'))&&!keys.some(k=>k.endsWith(':23')))")
    page.context.set_offline(True)
    page.reload()
    balance(page, 988500)
    assert finance_export(page)["transactions"] == original["transactions"]

    click(page, "tab", "Inicio")
    expect(page.locator(".daily-metric").first.locator("strong")).to_have_text("0 ₲")
    click(page, "spending-details")
    expect(page.locator("#modal")).to_contain_text("Exceso del presupuesto mensual original")
    expect(page.locator("#modal")).to_contain_text("Gasto especial ficticio")
    click(page, "daily-essential")
    page.locator("#f-essential").fill("2000")
    submit(page)

    def preview():
        click(page, "spending-details")
        click(page, "daily-replan")
        page.locator("#f-ideal").fill("12000")
        page.locator("#f-max").fill("18000")
        page.locator("#submit").click()
        expect(page.locator("#daily-replan-preview")).to_contain_text("3.600")
        expect(page.locator("#submit")).to_have_text("Confirmar replanificación")

    preview()
    page.locator("#close").click()
    assert not finance_export(page).get("planning", {}).get("dailyReplans")
    click(page, "tab", "Inicio")
    preview()
    submit(page)
    expect(page.locator(".daily-metric").first.locator("strong")).to_have_text("3.600 ₲")
    expect(page.locator(".daily-metric").first).to_contain_text("Dentro del plan replanificado")
    expect(page.locator(".daily-metric").first).to_contain_text("Máximo adicional")
    expect(page.locator(".daily-metric").last).to_contain_text("Hasta el próximo cobro")
    expect(page.locator(".daily-metric").last).to_contain_text("13/12/2026 · 5 días")
    expect(page.locator(".daily-spending [role=status]")).to_contain_text("Exceso del presupuesto mensual original")
    expect(page.locator(".hero-safe")).to_contain_text("Liquidez no comprometida")
    for width in (320, 390):
        page.set_viewport_size({"width": width, "height": 850})
        check_layout(page, "Inicio", width)
    click(page, "spending-details")
    sections = page.locator("#modal .spending-section > summary")
    assert sections.all_text_contents() == [
        "Presupuesto cotidiano", "Replanificación", "Liquidez", "Fondos protegidos",
        "Obligaciones antes del próximo cobro", "Obligaciones financiadas con el próximo cobro", "Excesos por categoría"
    ]
    page.get_by_text("Liquidez", exact=True).click()
    expect(page.locator("#modal .row").filter(has_text="Liquidez no comprometida")).to_be_visible()
    expect(page.locator("#modal")).to_contain_text("Exceso del plan hasta el próximo cobro")
    expect(page.locator("#modal")).to_contain_text("Esencial diario")
    page.locator("#close").click()

    click(page, "expense")
    page.locator("#f-amount").fill("3000")
    page.locator("#f-budget").select_option("food")
    submit(page)
    page.clock.set_fixed_time(datetime(2026, 12, 10, 18, tzinfo=timezone.utc))
    page.reload()
    expect(page.locator(".daily-metric").first.locator("strong")).to_have_text("3.750 ₲")
    saved = finance_export(page)
    assert saved["budgets"] == original["budgets"]
    assert saved["transactions"][:2] == original["transactions"]
    assert saved["planning"]["dailyReplans"][0]["original"]["maxExcess"] == 2000


if __name__ == "__main__":
    baseline = "2230713"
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
    print("Gasto cotidiano: actualización offline, exceso, esencial, confirmación y rebalanceo verificados.")
