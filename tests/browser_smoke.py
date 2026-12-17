"""Run with Python Playwright and an installed Chromium. Uses only fictional data."""
import json
import os
import re
import shutil
import tempfile
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from time import monotonic, sleep

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


def wait_for(page, expression):
    deadline = monotonic() + 10
    while monotonic() < deadline:
        if page.evaluate(expression):
            return
        sleep(.1)
    raise AssertionError(f"No se cumplió la condición: {expression}")


def upload(page, selector, value):
    page.locator(selector).set_input_files(
        {"name": "ficticio.json", "mimeType": "application/json",
         "buffer": json.dumps(value).encode()}
    )


def open_promo_admin(page):
    admin = page.locator("#promo-admin")
    if admin.count() and not admin.evaluate("element => element.open"):
        admin.locator(":scope > summary").click()


def click(page, action, identifier=None):
    if action in {"promo-export","promo-import","promo-debit","promo-history","promo-private-export"}:
        open_promo_admin(page)
    selector = f'[data-act="{action}"]'
    if identifier:
        selector += f'[data-id="{identifier}"]'
    page.locator(selector).first.click()


def submit(page):
    page.locator("#submit").click()
    expect(page.locator("#modal")).not_to_be_visible()


def export_json(page, action):
    with page.expect_download() as download:
        click(page, action)
    return json.loads(download.value.path().read_text())


def amount(text):
    return int(re.sub(r"[^0-9]", "", text))


def balance(page, expected):
    digits = f"{expected:,}".replace(",", r"[.,\s]")
    expect(page.locator("#balance")).to_have_text(re.compile(rf"^{digits}\s*₲$"))


def application_checks(browser, url, site):
    context = browser.new_context(
        viewport={"width": 360, "height": 780}, is_mobile=True,
        has_touch=True, device_scale_factor=2, timezone_id="America/Asuncion"
    )
    errors = []
    outside = []
    context.on("request", lambda request: outside.append(request.url)
               if not request.url.startswith(url) else None)
    page = context.new_page()
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("dialog", lambda dialog: dialog.accept())
    page.goto(url)
    wait_for(page, "navigator.serviceWorker.controller !== null")
    day = page.evaluate("new Intl.DateTimeFormat('en-CA',{timeZone:'America/Asuncion'}).format(new Date())")

    fixture = json.loads((ROOT / "demo.json").read_text())
    fixture["metadata"]["cutoffDate"] = day
    fixture["budgets"][0].update(period=day[:7], amount=300000, monthlyAmount=300000)
    upload(page, "#import", fixture)
    balance(page, 1000000)
    upload(page, "#import", fixture)
    expect(page.locator("#import")).to_have_js_property("value", "")
    balance(page, 1000000)
    assert page.evaluate("document.documentElement.scrollWidth === window.innerWidth")

    click(page, "tab", "Más")
    click(page, "promos")
    catalog = json.loads((ROOT / "promotions-demo.json").read_text())
    promo = catalog["promotions"][0]
    promo.update(startDate=day, endDate=day, verification="verified",
                 rateByModality={"physical": 15, "qr": 20}, modalities=["physical", "qr"],
                 branchDirectory={promo["merchant"]: ["Centro ficticio"]}, processors=["bancard_infonet"])
    upload(page, "#promo-import-file", catalog)
    expect(page.get_by_role("heading", name="Vista previa de importación")).to_be_visible()
    submit(page)
    upload(page, "#promo-import-file", catalog)
    expect(page.get_by_role("heading", name="Vista previa de importación")).to_be_visible()
    expect(page.locator("#fields")).to_contain_text("Sin cambios")
    submit(page)
    partial_catalog = {**catalog, "banks": ["Banco adicional ficticio"], "promotions": [
        {**promo, "id": "second-fiction", "bank": "Banco adicional ficticio", "merchant": "Otro comercio ficticio",
         "branchDirectory": {"Otro comercio ficticio": ["Norte ficticio"]}}
    ]}
    upload(page, "#promo-import-file", partial_catalog)
    expect(page.get_by_role("heading", name="Vista previa de importación")).to_be_visible()
    submit(page)
    assert len(export_json(page, "promo-export")["promotions"]) == 2
    click(page, "promo-filter")
    page.locator("#f-merchant").fill("Comercio ficticio")
    page.locator("#f-branch").fill("Centro")
    submit(page)
    expect(page.locator(".promo-result").filter(has_text="Comercio ficticio")).to_have_count(1)
    expect(page.locator(".promo-result").filter(has_text="Otro comercio ficticio")).to_have_count(0)

    click(page, "simulate")
    page.locator("#f-amount").fill("250000")
    page.locator("#f-budget").select_option("example-food")
    page.locator("#f-merchant").fill(promo["merchant"])
    page.locator("#f-branch").fill("Centro ficticio")
    page.locator("#f-processor").select_option("bancard_infonet")
    label = f"Tarjeta de ejemplo · {promo['merchant']}"
    for mode, benefit in [("physical", 37500), ("qr", 50000)]:
        page.locator("#f-modality").select_option(mode)
        page.locator("#submit").click()
        row = page.locator("#feedback .card").filter(has_text=label).locator(".row").filter(has_text="Beneficio potencial")
        expect(row).to_have_count(1)
        assert amount(row.locator(".num").inner_text()) == benefit
    page.locator("#close").click()

    click(page, "tab", "Inicio")
    balance(page, 1000000)
    click(page, "expense")
    page.locator("#f-amount").fill("250000")
    page.locator("#f-description").fill("<img src=x> Compra ficticia")
    page.locator("#f-method").select_option("card:fiction-card")
    page.locator("#f-promo").select_option(promo["id"])
    page.locator(".payment-details summary").click()
    page.locator("#f-merchant").fill(promo["merchant"])
    page.locator("#f-branch").fill("Centro ficticio")
    page.locator("#f-modality").select_option("qr")
    page.locator("#f-processor").select_option("bancard_infonet")
    submit(page)
    balance(page, 1000000)
    assert amount(page.locator("#safe").inner_text()) == 700000
    click(page, "tab", "Tarjetas")
    click(page, "card-detail", "fiction-card")
    click(page, "pay")
    page.locator("#f-amount").fill("100000")
    submit(page)
    click(page, "cardrefund")
    page.locator("#f-amount").fill("50000")
    submit(page)
    click(page, "tab", "Inicio")
    balance(page, 950000)

    click(page, "tab", "Más")
    click(page, "tab", "Respaldos")
    book = export_json(page, "export")
    click(page, "tab", "Más")
    assert [t["amount"] for t in book["transactions"]] == [250000, 100000, 50000]
    click(page, "promos")
    click(page, "promo-debit")
    page.locator("#f-name").fill("Débito ficticio")
    page.locator("#f-bank").fill("Banco ficticio")
    submit(page)
    open_promo_admin(page)
    page.get_by_text("Respaldo privado de promociones", exact=True).click()
    private = export_json(page, "promo-private-export")
    assert len(private["catalog"]["history"]) == 2
    assert len(private["catalog"]["debitCards"]) == 1
    public = export_json(page, "promo-export")
    assert "debitCards" not in public and "history" not in public
    upload(page, "#promo-import-file", private)
    expect(page.get_by_role("heading", name="Restaurar respaldo privado de promociones")).to_be_visible()
    submit(page)

    stale = context.new_page()
    stale.on("dialog", lambda dialog: dialog.accept())
    stale.goto(url)
    balance(stale, 950000)
    click(page, "tab", "Inicio")
    context.set_offline(True)
    page.reload()
    balance(page, 950000)
    click(page, "expense")
    page.locator("#f-method").select_option("cash")
    page.locator("#f-amount").fill("10000")
    page.locator("#f-description").fill("Compra offline ficticia")
    submit(page)
    balance(page, 940000)
    click(stale, "expense")
    stale.locator("#f-amount").fill("1000")
    stale.locator("#submit").click()
    expect(stale.locator("#feedback")).to_contain_text("Otra pestaña guardó cambios")
    stale.close()
    page.close()
    page = context.new_page()
    page.goto(url + "?offline=1")
    balance(page, 940000)
    click(page, "tab", "Movimientos")
    expect(page.locator("main")).to_contain_text("<img src=x> Compra ficticia")
    expect(page.locator('img[src="x"]')).to_have_count(0)
    context.set_offline(False)
    worker = site / "service-worker.js"
    source = worker.read_text()
    worker.write_text(source.replace("prefix + '17'", "prefix + 'smoke-update'"))
    page.evaluate("async () => (await navigator.serviceWorker.ready).update()")
    wait_for(page, "caches.keys().then(keys => keys.some(key => key.endsWith('smoke-update')) && !keys.some(key => key.endsWith(':17')))")
    page.reload()
    balance(page, 940000)
    click(page, "tab", "Más")
    click(page, "promos")
    open_promo_admin(page)
    page.get_by_text("Respaldo privado de promociones", exact=True).click()
    assert export_json(page, "promo-private-export") == private
    assert not errors, errors
    # The query is still within the same relative project path.
    assert not outside, outside

    context.close()
    return book


def desktop_checks(playwright, url, browser_options, book):
    with tempfile.TemporaryDirectory() as profile:
        desktop_context = playwright.chromium.launch_persistent_context(
            profile, viewport={"width": 1280, "height": 800}, **browser_options
        )
        try:
            desktop = desktop_context.pages[0]
            desktop.goto(url)
            expect(desktop.get_by_role("heading", name="Bienvenido")).to_be_visible()
            desktop.on("dialog",lambda dialog: dialog.accept())
            upload(desktop, "#import", book)
            balance(desktop, 950000)
            wait_for(desktop, "navigator.serviceWorker.controller !== null")
            session = desktop_context.new_cdp_session(desktop)
            install_errors = session.send("Page.getInstallabilityErrors")["installabilityErrors"]
            assert not install_errors, install_errors
        finally:
            desktop_context.close()


def main():
    with tempfile.TemporaryDirectory() as directory, sync_playwright() as playwright:
        root = Path(directory)
        site = root / "control-diario-finanzas-daniel"
        site.mkdir()
        deploy = (ROOT / ".github/workflows/deploy.yml").read_text().splitlines()
        files = next(line.split()[1:-1] for line in deploy if line.strip().startswith("cp index.html "))
        for filename in files:
            shutil.copy(ROOT / filename, site / filename)
        with ThreadingHTTPServer(("127.0.0.1", 0), partial(QuietHandler, directory=root)) as server:
            Thread(target=server.serve_forever, daemon=True).start()
            options = {"executable_path": os.environ.get("CHROMIUM", shutil.which("chromium"))}
            browser = playwright.chromium.launch(**options)
            url = f"http://127.0.0.1:{server.server_port}/{site.name}/"
            try:
                book = application_checks(browser, url, site)
                desktop_checks(playwright, url, options, book)
            finally:
                browser.close()
                server.shutdown()
    print("Chromium: móvil y escritorio, catálogo, compra/pago/reintegro, respaldo, concurrencia, offline y actualización correctos")


if __name__ == "__main__":
    main()
