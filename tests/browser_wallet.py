"""Wallet and Comecipar smoke test, using only fictional instruments."""
import argparse
import base64
import json
import shutil
import subprocess
import tempfile
from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from playwright.sync_api import expect, sync_playwright

from browser_smoke import ROOT, balance, click, open_promo_admin, export_json, submit, upload, wait_for
from browser_v24 import UpgradeHandler, asset_list, check_layout

BASELINE = "ef3f90c"


def show_wallet(page):
    click(page, "tab", "Tarjetas")
    click(page, "wallet-filter", "all")


def finance_export(page):
    click(page, "tab", "Más")
    click(page, "tab", "Respaldos")
    return export_json(page, "export")


def private_export(page):
    click(page, "tab", "Más")
    click(page, "promos")
    open_promo_admin(page)
    page.get_by_text("Respaldo privado de promociones", exact=True).click()
    return export_json(page, "promo-private-export")


def run(browser, url, site, screenshots):
    context = browser.new_context(viewport={"width": 390, "height": 850}, is_mobile=True, has_touch=True)
    page = context.new_page()
    errors = []
    outside = []
    context.on("request", lambda request: outside.append(request.url) if not request.url.startswith(url) else None)
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("dialog", lambda dialog: dialog.accept())
    page.goto(url)
    wait_for(page, "navigator.serviceWorker.controller !== null")
    today = page.evaluate("new Intl.DateTimeFormat('en-CA',{timeZone:'America/Asuncion'}).format(new Date())")
    book = json.loads((ROOT / "demo.json").read_text())
    book["metadata"]["cutoffDate"] = today
    book["accounts"] = [
        {"id": "demo", "name": "Ahorro Comecipar ficticio", "type": "savings", "openingBalance": 1000000,
         "network": "infonet", "color": "emerald"},
        {"id": "other", "name": "Cuenta ficticia alternativa", "type": "bank", "openingBalance": 0}
    ]
    book["loans"] = [{"id": "fake-loan", "name": "Préstamo Comecipar ficticio", "outstandingPrincipal": 123000}]
    franchise = [
        ("bnf-visa", "BNF", "Visa", "Clásica"),
        ("basa-mastercard", "Basa", "Mastercard", "Classic"),
        ("continental-classic", "Continental", "Mastercard", "Clásica"),
        ("continental-gold", "Continental", "Visa", "Oro")
    ]
    book["cards"] = [
        {**book["cards"][0], "name": "Crédito ficticio " + str(i + 1), "id": key, "bank": bank, "brand": brand,
         "productCategory": product}
        for i, (key, bank, brand, product) in enumerate(franchise)
    ]
    upload(page, "#import", book)
    balance(page, 1000000)
    prior_book = finance_export(page)
    click(page, "tab", "Más")
    click(page, "promos")
    definition = json.loads((ROOT / "promotions-demo.json").read_text())
    definition["banks"] = ["Itaú"]
    campaign = definition["promotions"][0]
    campaign.update(bank="Itaú", startDate=today, endDate=today, eligibleBrands=["Mastercard"],
                    verification="verified", paymentMethod="debit")
    initial = {"schemaVersion": "promociones_respaldo_privado_v1", "catalog": {
        **definition, "history": [], "debitCards": [
            {"id": "itau-test", "name": "Débito ficticio A", "brand": "Mastercard", "bank": "Itaú", "accountId": "demo"},
            {"id": "eko-test", "name": "Débito ficticio B", "brand": "Mastercard", "bank": "Eko", "accountId": "demo"}
        ]
    }}
    upload(page, "#promo-import-file", initial)
    expect(page.get_by_role("heading", name="Restaurar respaldo privado de promociones")).to_be_visible()
    submit(page)
    prior_catalog = private_export(page)

    for filename in asset_list():
        shutil.copy(ROOT / filename, site / filename)
    page.evaluate("async () => (await navigator.serviceWorker.ready).update()")
    wait_for(page, "caches.keys().then(keys => keys.some(k=>k.endsWith(':11')) && !keys.some(k=>k.endsWith(':6')))")
    context.set_offline(True)
    page.reload()
    balance(page, 1000000)
    assert finance_export(page) == prior_book
    assert private_export(page) == prior_catalog
    show_wallet(page)
    names = ["bnf-visa","basa-mastercard","continental-classic","continental-gold","itau-debit","eko-debit"]
    for name in names:
        expect(page.locator(f".wallet-grid .wallet-{name}")).to_have_count(1)
    click(page, "wallet-filter", "credit")
    expect(page.locator(".wallet-grid .wallet-face")).to_have_count(4)
    click(page, "wallet-filter", "debit")
    expect(page.locator(".wallet-grid .wallet-face")).to_have_count(2)
    expect(page.get_by_role("heading", name="Resumen de crédito")).to_have_count(0)

    for instrument, charge in [("itau-test", "50000"), ("eko-test", "30000")]:
        page.locator(f'[data-act="debit-detail"][data-id="{instrument}"]').tap()
        expect(page.get_by_text("Saldo de la cuenta", exact=True)).to_be_visible()
        expect(page.get_by_text("Línea de crédito", exact=True)).to_have_count(0)
        if instrument=="itau-test":
            page.get_by_text("Promociones compatibles", exact=True).click()
            expect(page.locator(".row").filter(has_text=campaign["merchant"])).to_be_visible()
        click(page, "debit-buy", instrument)
        expect(page.locator("#f-account")).to_be_disabled()
        expect(page.locator("#f-account")).to_have_value("demo")
        page.locator("#f-amount").fill(charge)
        page.locator("#f-description").fill("Compra de débito ficticia "+instrument)
        submit(page)
        click(page, "cards")

    stale = context.new_page()
    stale.goto(url)
    expect(stale.locator("#balance")).to_be_visible()
    click(stale, "tab", "Tarjetas")
    click(stale, "debit-detail", "itau-test")
    click(stale, "debit-buy", "itau-test")
    stale.locator("#f-amount").fill("1000")

    click(page, "debit-detail", "itau-test")
    click(page, "debit-edit", "itau-test")
    page.locator("#f-account").select_option("other")
    page.locator("#f-lastFour").fill("0042")
    page.get_by_text("Ilustración personal", exact=True).click()
    encoded = page.evaluate("""() => {
        const canvas = document.createElement('canvas');
        canvas.width = 32; canvas.height = 24;
        canvas.getContext('2d').fillRect(0,0,32,24);
        return canvas.toDataURL('image/png').split(',')[1];
    }""")
    page.locator("#f-artwork").set_input_files({"name": "fondo-ficticio.png",
        "mimeType": "image/png", "buffer": base64.b64decode(encoded)})
    submit(page)
    expect(page.locator(".wallet-art")).to_have_count(1)
    expect(page.locator(".wallet-suffix")).to_have_text("•••• 0042")
    stale.locator("#submit").click()
    expect(stale.locator("#feedback")).to_contain_text("Otra pestaña")
    stale.close()

    click(page, "debit-refund", "itau-test")
    page.locator("#f-amount").fill("10000")
    submit(page)
    page.get_by_text("Reintegros", exact=True).click()
    expect(page.locator(".row").filter(has_text="Reintegro de débito")).to_be_visible()
    click(page, "tab", "Inicio")
    balance(page, 930000)
    click(page, "account-detail", "demo")
    expect(page.locator(".wallet-comecipar")).to_contain_text("Infonet")
    expect(page.locator(".wallet-comecipar")).to_contain_text("930.000")
    expect(page.get_by_text("Préstamo Comecipar ficticio", exact=True)).to_have_count(0)
    expect(page.get_by_text("Actividad del mes", exact=True)).to_be_visible()

    updated = finance_export(page)
    assert len(updated["transactions"]) == 3
    assert [t["accountId"] for t in updated["transactions"]] == ["demo"] * 3
    assert [t["amount"] for t in updated["transactions"]] == [50000,30000,10000]
    assert updated["loans"] == prior_book["loans"]
    recovered = private_export(page)
    profile = next(x for x in recovered["catalog"]["debitCards"] if x["id"]=="itau-test")
    assert (profile["last4"], profile["accountId"], profile["template"]) == ("0042","other","auto")
    assert profile["artwork"].startswith("data:image/jpeg;base64,")
    public_catalog = export_json(page,"promo-export")
    assert "debitCards" not in public_catalog and public_catalog["promotions"] == prior_catalog["catalog"]["promotions"]

    page.reload()
    balance(page, 930000)
    show_wallet(page)
    click(page,"debit-detail","itau-test")
    click(page,"debit-edit","itau-test")
    page.get_by_text("Ilustración personal",exact=True).click()
    page.locator('[name="removeArtwork"]').check()
    submit(page)
    expect(page.locator(".wallet-art")).to_have_count(0)
    click(page, "tab", "Más")
    click(page, "settings")
    click(page, "appearance")
    page.locator("#f-textSize").select_option("large")
    submit(page)
    for dark in [False,True]:
        if dark:
            page.locator("#theme").click()
            expect(page.locator("body")).to_have_class("dark")
        for width in [320,360,390,412,430,1280]:
            page.set_viewport_size({"width":width,"height":850})
            show_wallet(page)
            check_layout(page,"billetera",width)
            card = page.locator(".wallet-grid .wallet-bnf-visa")
            box = card.bounding_box()
            assert box and 1.40 < box["width"]/box["height"] < 1.75, (width,box)
            if screenshots and width==1280:
                page.screenshot(path=screenshots / ("billetera-oscura.png" if dark else "billetera.png"))
            click(page,"tab","Inicio")
            click(page,"account-detail","demo")
            check_layout(page,"Comecipar",width)
            if screenshots and width==390 and not dark:
                page.screenshot(path=screenshots / "comecipar.png")
    show_wallet(page)
    click(page,"card-detail","bnf-visa")
    click(page,"credit-convert","bnf-visa")
    page.locator("#f-account").select_option("demo")
    submit(page)
    expect(page.get_by_role("heading",name="Cuenta asociada")).to_be_visible()
    click(page,"debit-convert","bnf-visa")
    page.locator("#f-closing").fill("10")
    page.locator("#f-due").fill("4")
    page.locator("#f-limit").fill("200000")
    submit(page)
    expect(page.get_by_role("heading",name="Saldo y crédito")).to_be_visible()
    page.reload()
    balance(page,930000)
    show_wallet(page)
    expect(page.locator('[data-act="card-detail"][data-id="bnf-visa"]')).to_have_count(1)
    expect(page.locator('[data-act="debit-detail"][data-id="bnf-visa"]')).to_have_count(0)
    assert not errors, errors
    assert not outside, outside
    context.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--screenshots",type=Path)
    options=parser.parse_args()
    if options.screenshots:
        options.screenshots.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory() as directory, sync_playwright() as playwright:
        root=Path(directory)
        site=root/"control-diario-finanzas-daniel"
        site.mkdir()
        for filename in asset_list(BASELINE):
            (site/filename).write_bytes(subprocess.check_output(["git","show",f"{BASELINE}:{filename}"],cwd=ROOT))
        with ThreadingHTTPServer(("127.0.0.1",0),partial(UpgradeHandler,directory=root)) as server:
            Thread(target=server.serve_forever,daemon=True).start()
            browser=playwright.chromium.launch(executable_path=shutil.which("chromium"))
            try:
                run(browser,f"http://127.0.0.1:{server.server_port}/{site.name}/",site,options.screenshots)
            finally:
                browser.close()
                server.shutdown()
    print("Billetera: seis diseños, actualización V2.4, débito, reintegro, respaldo, claro y oscuro, tamaños móviles y modo offline verificados")


if __name__ == "__main__":
    main()
