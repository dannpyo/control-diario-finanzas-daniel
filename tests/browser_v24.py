"""Exercise an actual V2.3-to-V2.4 upgrade and mobile layouts using fictional data."""
import argparse
import json
import shutil
import subprocess
import tempfile
from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from playwright.sync_api import expect, sync_playwright

from browser_smoke import (ROOT, QuietHandler, balance, click, export_json, submit, upload, wait_for)

BASELINE = "92ba959"


class UpgradeHandler(QuietHandler):
    def send_head(self):
        # Serve the two snapshots even if both were written within one second.
        if "If-Modified-Since" in self.headers:
            del self.headers["If-Modified-Since"]
        return super().send_head()



def asset_list(ref=None):
    relative = ".github/workflows/deploy.yml"
    workflow = subprocess.check_output(["git", "show", f"{ref}:{relative}"], cwd=ROOT).decode() if ref else (ROOT / relative).read_text()
    return next(line.split()[1:-1] for line in workflow.splitlines() if line.strip().startswith("cp index.html "))


def check_layout(page, view, width):
    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"), (view, width)
    for label in page.locator("nav button span:visible").all():
        box = label.bounding_box()
        parent = label.locator("..").bounding_box()
        assert box and parent and box["width"] <= parent["width"] + 1, (view, width, label.inner_text())
    broken = page.locator("main").evaluate('''main => [...main.querySelectorAll(".num")].filter(el => {
        if (!el.offsetHeight || !el.textContent.includes("₲")) return false;
        const range = document.createRange();
        range.selectNodeContents(el);
        const rects = [...range.getClientRects()];
        const lines = new Set(rects.map(rect => Math.round(rect.top)));
        return lines.size > 1 || rects.some(rect => rect.right > innerWidth + 1 || rect.left < -1);
    }).map(el => el.innerText)''')
    assert not broken, (view, width, broken)
    assert page.locator("nav button").evaluate_all("buttons => buttons.every(button => button.getBoundingClientRect().height >= 44)")


def fixture(page):
    d = page.evaluate("new Intl.DateTimeFormat('en-CA',{timeZone:'America/Asuncion'}).format(new Date())")
    prev = page.evaluate("d => new Date(Date.parse(d) - 86400000).toISOString().slice(0,10)", d)
    book = json.loads((ROOT / "demo.json").read_text())
    book["metadata"]["cutoffDate"] = d
    book["accounts"] = [
        {"id": "demo", "name": "Cuenta de ejemplo", "openingBalance": 3280000},
        {"id": "savings", "name": "Ahorro ficticio", "openingBalance": 4500000, "type": "savings", "color": "blue"},
        {"id": "cash", "name": "Efectivo", "openingBalance": 180000, "type": "cash", "color": "amber"}
    ]
    book["cards"][0].update(productCategory="Clásica", last4="0042")
    book["transactions"] = [
        {"id": "actual", "type": "expense", "amount": 50000, "date": d, "accountId": "demo",
         "description": "Factura ficticia", "affectsBalance": True},
        {"id": "historical", "type": "expense", "amount": 85000, "date": prev,
         "accountId": "demo", "historical": True, "affectsBalance": False},
        {"id": "void", "type": "expense", "amount": 125000, "date": d,
         "accountId": "demo", "affectsBalance": True, "voided": True}
    ]
    book["obligations"] = [
        {"id": "bill", "name": "Factura ficticia", "amount": 50000, "dueDate": d, "essential": True},
        {"id": "historic-bill", "name": "Entrega de apertura", "amount": 80000, "dueDate": prev, "essential": True},
        {"id": "rent", "name": "Alquiler de ejemplo", "amount": 600000, "dueDate": d, "essential": True}
    ]
    book["goals"] = [{"id": "goal", "name": "Fondo de ejemplo", "amount": 50000, "obligationId": "bill"}]
    book["reserves"] = [{"id": "reserve", "targetId": "bill", "amount": 50000}]
    book["pending"] = ["Revisar extracto ficticio"]
    book["incomes"]["scheduled"] = [{"id": "scheduled", "name": "Ingreso previsto ficticio", "amount": 2800000, "date": d}]
    return book, d, prev


def run(browser, url, site, screenshots):
    context = browser.new_context(viewport={"width": 390, "height": 850}, is_mobile=True, has_touch=True)
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("dialog", lambda dialog: dialog.accept())
    page.goto(url)
    wait_for(page, "navigator.serviceWorker.controller !== null")
    expect(page.locator("header")).to_contain_text("V2.3")
    book, today, yesterday = fixture(page)
    upload(page, "#import", book)
    balance(page, 7910000)
    click(page, "tab", "Más")
    before = export_json(page, "export")
    click(page, "promos")
    catalog = json.loads((ROOT / "promotions-demo.json").read_text())
    upload(page, "#promo-import-file", catalog)
    expect(page.get_by_role("heading", name="Vista previa de importación")).to_be_visible()
    submit(page)
    before_catalog = export_json(page, "promo-export")

    for filename in asset_list():
        shutil.copy2(ROOT / filename, site / filename)
    page.evaluate("async () => (await navigator.serviceWorker.ready).update()")
    wait_for(page, "caches.keys().then(keys => keys.some(k => k.endsWith(':21')) && !keys.some(k => k.endsWith(':5')))")
    context.set_offline(True)
    page.reload()
    expect(page.locator("header")).to_contain_text("V2.6.0")
    balance(page, 7910000)
    click(page, "tab", "Más")
    click(page, "tab", "Respaldos")
    assert export_json(page, "export") == before
    click(page, "promos")
    assert export_json(page, "promo-export") == before_catalog

    click(page, "tab", "Inicio")
    click(page, "account-detail", "demo")
    expect(page.get_by_role("heading", name="Cuenta de ejemplo")).to_be_visible()
    click(page, "account-reconcile", "demo")
    page.locator("#f-amount").fill("3300000")
    submit(page)
    expect(page.locator("main")).to_contain_text("Diferencia registrada al conciliar")
    click(page, "tab", "Inicio")
    balance(page, 7980000)
    click(page, "tab", "Obligaciones")
    click(page, "ob-detail", "historic-bill")
    click(page, "ob-historical", "historic-bill")
    page.locator("#f-date").fill(yesterday)
    submit(page)
    expect(page.locator("main")).to_contain_text("Pagada")
    click(page, "ob-list")
    click(page, "ob-detail", "bill")
    click(page, "ob-link", "bill")
    submit(page)
    expect(page.locator("main")).to_contain_text("Pagada")
    click(page, "tab", "Más")
    click(page, "goals")
    expect(page.locator('progress')).to_have_js_property("value", 100)
    click(page, "tab", "Movimientos")
    click(page, "tx-edit", "actual")
    page.locator("#f-description").fill("Factura revisada ficticia")
    page.locator("#submit").click()
    expect(page.locator("#tx-impact")).to_contain_text("Vista previa del impacto")
    submit(page)
    expect(page.locator("main")).to_contain_text("Factura revisada ficticia")
    click(page, "tab", "Inicio")
    balance(page, 7980000)

    click(page, "tab", "Más")
    click(page, "subscriptions")
    click(page, "sub-edit")
    page.locator("#f-name").fill("Renovación ficticia")
    page.locator("#f-amount").fill("40000")
    page.locator("#f-next").fill(today)
    page.locator("#f-account").select_option("cash")
    submit(page)
    click(page, "sub-charge")
    submit(page)
    click(page, "sub-edit", page.locator('[data-act="sub-charge"]').get_attribute("data-id"))
    page.locator("#f-status").select_option("cancelled")
    submit(page)
    expect(page.locator("main")).to_contain_text("Sin renovación prevista")
    click(page, "tab", "Inicio")
    balance(page, 7940000)

    click(page, "tab", "Más")
    click(page, "pending")
    click(page, "task-edit", "0")
    page.locator("#f-priority").select_option("high")
    submit(page)
    click(page, "task-resolved", "0")
    expect(page.locator("main")).to_contain_text("Resuelto")
    click(page, "tab", "Obligaciones")
    click(page, "ob-detail", "rent")
    click(page, "ob-plan", "rent")
    page.locator("#f-date").fill(today)
    submit(page)
    click(page, "tab", "Más")
    click(page, "calendar")
    click(page, "calendar-mode", "agenda")
    expect(page.locator("main")).to_contain_text("Pago planificado")
    expect(page.locator("main")).to_contain_text("Vencimiento")

    def routes():
        yield "inicio", lambda: click(page, "tab", "Inicio")
        yield "cuenta", lambda: (click(page, "tab", "Inicio"), click(page, "account-detail", "demo"))
        yield "obligaciones", lambda: click(page, "tab", "Obligaciones")
        yield "tarjetas", lambda: click(page, "tab", "Tarjetas")
        yield "tarjeta", lambda: (click(page, "tab", "Tarjetas"), click(page, "card-detail", "fiction-card"))
        yield "mas", lambda: click(page, "tab", "Más")
        yield "movimientos", lambda: click(page, "tab", "Movimientos")

    tap = page.locator("nav").get_by_role("button", name="Tarjetas", exact=True)
    tap.tap()
    expect(tap).to_have_attribute("aria-current", "page")
    for font in ["normal", "large"]:
        click(page, "tab", "Más")
        click(page, "settings")
        click(page, "appearance")
        page.locator("#f-textSize").select_option(font)
        page.locator("#f-theme").select_option("dark" if font == "large" else "light")
        submit(page)
        expect(page.locator("body")).to_have_attribute("data-text", font)
        for width in [320, 360, 390, 412, 430, 1280]:
            page.set_viewport_size({"width": width, "height": 850})
            for view, navigate in routes():
                navigate()
                check_layout(page, view, width)
                if screenshots and font == "normal" and width == 390 and view in {"inicio","cuenta","obligaciones","tarjetas","mas"}:
                    page.screenshot(path=screenshots / f"{view}.png", animations="disabled")
    click(page, "tab", "Inicio")
    page.locator("#privacy").click()
    expect(page.locator("#balance")).to_have_text("•••• ₲")
    page.reload()
    expect(page.locator("#balance")).to_have_text("•••• ₲")
    page.locator("#privacy").click()
    balance(page, 7940000)
    click(page, "expense")
    expect(page.get_by_role("dialog", name="Registrar gasto")).to_be_visible()
    page.keyboard.press("Escape")
    expect(page.get_by_role("dialog")).not_to_be_visible()
    assert not errors, errors
    context.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--screenshots", type=Path)
    options = parser.parse_args()
    if options.screenshots:
        options.screenshots.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as directory, sync_playwright() as playwright:
        root = Path(directory)
        site = root / "control-diario-finanzas-daniel"
        site.mkdir()
        for filename in asset_list(BASELINE):
            (site / filename).write_bytes(subprocess.check_output(["git", "show", f"{BASELINE}:{filename}"], cwd=ROOT))
        with ThreadingHTTPServer(("127.0.0.1", 0), partial(UpgradeHandler, directory=root)) as server:
            Thread(target=server.serve_forever, daemon=True).start()
            browser = playwright.chromium.launch(executable_path=shutil.which("chromium"))
            try:
                run(browser, f"http://127.0.0.1:{server.server_port}/{site.name}/", site, options.screenshots)
            finally:
                browser.close()
                server.shutdown()
    print("V2.4: actualización V2.3, conservación de ambos respaldos, flujos nuevos offline y 12 combinaciones de ancho/texto correctas")


if __name__ == "__main__":
    main()
