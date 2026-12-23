"""Account cards and income routing smoke test, with fictional data only."""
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

from browser_smoke import ROOT, balance, click, submit, upload, wait_for
from browser_v24 import UpgradeHandler, asset_list, check_layout
from browser_wallet import finance_export, private_export

BASELINE = "98a0cca"
ACCOUNTS = [
    ("bnf", "BNF ficticio", 1000000, "bank"), ("itau", "Itaú ficticio", 500000, "bank"),
    ("comecipar", "Comecipar ficticio", 750000, "savings"), ("continental", "Continental ficticio", 600000, "bank"),
    ("eko", "Eko ficticio", 250000, "bank"), ("cash", "Efectivo ficticio", 100000, "cash"),
    ("generic", "Otra cuenta ficticia", 310000, "other")
]


def show_accounts(page):
    click(page, "tab", "Más")
    click(page, "accounts")


def titles(page, selector=".account-grid .account-face"):
    return page.locator(selector).evaluate_all("els => els.map(el => el.dataset.id)")


def run(browser, url, site, screenshots):
    context = browser.new_context(viewport={"width": 390, "height": 850}, is_mobile=True, has_touch=True)
    page = context.new_page()
    errors, outside = [], []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("dialog", lambda dialog: dialog.accept())
    context.on("request", lambda request: outside.append(request.url) if not request.url.startswith(url) else None)
    page.goto(url)
    wait_for(page, "navigator.serviceWorker.controller !== null")
    today = page.evaluate("new Intl.DateTimeFormat('en-CA',{timeZone:'America/Asuncion'}).format(new Date())")
    book = json.loads((ROOT / "demo.json").read_text())
    book["metadata"]["cutoffDate"] = today
    book["accounts"] = [{"id": key, "name": name, "openingBalance": opening, "type": kind}
                        for key, name, opening, kind in ACCOUNTS]
    legacy = next(a for a in book["accounts"] if a["id"] == "comecipar")
    legacy.update(template="comecipar-green", network="infonet")
    book["transactions"] = [
        {"id":"come-receipt","type":"income","amount":15000,"date":today,"accountId":"comecipar",
         "description":"Depósito ficticio de ahorro"},
        {"id":"come-expense","type":"expense","amount":15000,"date":today,"accountId":"comecipar",
         "description":"Gasto ficticio de ahorro"}
    ]
    book["loans"] = [{"id": "loan-come", "name": "Préstamo Comecipar ficticio", "outstandingPrincipal": 50000}]
    upload(page, "#import", book)
    balance(page, 3510000)
    show_accounts(page)
    expect(page.locator(".account-skin-comecipar-green")).to_be_visible()
    prior_book = finance_export(page)
    click(page, "tab", "Más")
    click(page, "promos")
    original_catalog = json.loads((ROOT / "promotions-demo.json").read_text())
    catalog = {"schemaVersion": "promociones_respaldo_privado_v1", "catalog": {
        **original_catalog, "history": [],
        "debitCards": [{"id": f"test-{index}", "name": f"Débito ficticio {index}",
                        "accountId": "bnf", "bank": "BNF"} for index in range(1,3)]
    }}
    upload(page, "#promo-import-file", catalog)
    expect(page.get_by_role("heading", name="Restaurar respaldo privado de promociones")).to_be_visible()
    submit(page)
    prior_catalog = private_export(page)

    for filename in asset_list():
        shutil.copy(ROOT / filename, site / filename)
    page.evaluate("async () => (await navigator.serviceWorker.ready).update()")
    wait_for(page, "caches.keys().then(keys=>keys.some(k=>k.endsWith(':25'))&&!keys.some(k=>k.endsWith(':8')))")
    context.set_offline(True)
    page.reload()
    balance(page, 3510000)
    assert finance_export(page) == prior_book
    assert private_export(page) == prior_catalog
    show_accounts(page)
    for key, *_ in ACCOUNTS:
        expect(page.locator(f".account-skin-{key}[data-id='{key}']")).to_have_count(1)
    expect(page.locator(".account-balance")).to_have_count(7)
    if screenshots:
        page.set_viewport_size({"width": 1280, "height": 930})
        page.screenshot(path=screenshots / "mis-cuentas.png")
        page.set_viewport_size({"width": 390, "height": 850})

    click(page, "account-detail", "comecipar")
    face = page.locator(".account-face.account-skin-comecipar")
    expect(face.locator(".account-brand")).to_have_text("Comecipar")
    expect(face.locator(".account-balance")).to_have_text("750.000 ₲")
    expect(face.locator(".account-symbols svg")).to_have_count(2)
    expect(face.locator(".wallet-motif .motif-line")).to_have_count(1)
    expect(face.locator(".account-caption").first).to_contain_text("Infonet")
    expect(page.locator(".account-blue-actions button svg")).to_have_count(5)
    for label in ["Ingresos", "Egresos", "Transferencias recibidas", "Transferencias enviadas"]:
        expect(page.locator("#app .row").filter(has_text=label)).to_be_visible()
    expect(page.locator("#app .row").filter(has_text="Depósito ficticio de ahorro")).to_be_visible()
    expect(page.locator("#app .row").filter(has_text="Gasto ficticio de ahorro")).to_be_visible()
    expect(page.get_by_text("Conciliación pendiente.")).to_be_visible()
    if screenshots:
        page.screenshot(path=screenshots / "comecipar.png")
    click(page, "account-edit", "comecipar")
    expect(page.locator("#f-template")).to_have_value("comecipar")
    expect(page.locator("#f-template option[value='comecipar-green']")).to_have_count(0)
    page.locator("#close").click()
    click(page, "account-list")

    click(page, "account-detail", "bnf")
    expect(page.get_by_role("button", name="Débito ficticio 1")).to_be_visible()
    expect(page.get_by_role("button", name="Débito ficticio 2")).to_be_visible()
    click(page, "account-edit", "bnf")
    page.locator("#f-type").select_option("cash")
    page.locator("#submit").click()
    expect(page.locator("#feedback")).to_contain_text("tarjetas de débito")
    page.locator("#f-type").select_option("bank")
    page.locator("#f-name").fill("Cuenta principal ficticia")
    page.locator("#f-alias").fill("Ahorro principal")
    page.locator("#f-bank").fill("BNF")
    page.locator("#f-favorite").select_option("yes")
    page.locator("#f-order").fill("2")
    submit(page)
    expect(page.get_by_role("heading", name="Ahorro principal")).to_be_visible()
    click(page, "account-list")
    click(page, "account-detail", "itau")
    click(page, "account-edit", "itau")
    page.locator("#f-favorite").select_option("yes")
    page.locator("#f-order").fill("1")
    page.locator("#f-home").select_option("no")
    submit(page)
    click(page, "tab", "Inicio")
    assert titles(page)[0] == "bnf" and len(titles(page)) == 6 and "itau" not in titles(page)
    click(page, "accounts")
    click(page, "account-detail", "itau")
    click(page, "account-edit", "itau")
    page.locator("#f-home").select_option("yes")
    submit(page)
    click(page, "tab", "Inicio")
    assert titles(page)[:2] == ["itau", "bnf"] and len(titles(page)) == 7
    page.locator("#privacy").click()
    expect(page.locator("#balance")).to_have_text("•••• ₲")
    expect(page.locator(".account-balance")).to_have_text(["•••• ₲"] * 7)
    page.locator("#privacy").click()
    balance(page, 3510000)

    show_accounts(page)
    click(page, "account-detail", "generic")
    click(page, "account-edit", "generic")
    page.locator("#f-color").select_option("violet")
    page.locator("#f-template").select_option("generic")
    page.locator("#f-icon").select_option("goal")
    page.get_by_text("Ilustración personal", exact=True).click()
    encoded = page.evaluate("() => document.createElement('canvas').toDataURL('image/png').split(',')[1]")
    page.locator("#f-artwork").set_input_files({"name":"fondo-ficticio.png", "mimeType":"image/png", "buffer":base64.b64decode(encoded)})
    submit(page)
    expect(page.locator(".account-face.account-custom-color.tone-violet .wallet-art")).to_have_count(1)

    click(page, "tab", "Más")
    click(page, "expected")
    click(page, "newincome")
    page.locator("#f-name").fill("Cobro ficticio")
    page.locator("#f-amount").fill("90000")
    page.locator("#f-account").select_option("bnf")
    submit(page)
    expect(page.locator("#app .row").filter(has_text="Cobro ficticio")).to_contain_text("Ahorro principal")
    click(page, "income-target")
    page.locator("#f-account").select_option("itau")
    submit(page)
    click(page, "tab", "Inicio")
    balance(page, 3510000)
    page.get_by_text("Cómo se calcula la liquidez no comprometida",exact=True).click()
    click(page,"salary")
    page.locator("#f-income").select_option(index=1)
    expect(page.locator("#f-account")).to_have_value("itau")
    page.locator("#close").click()
    click(page, "account-detail", "itau")
    expect(page.get_by_role("heading", name="Ingresos previstos asociados")).to_be_visible()
    expect(page.locator("#app .row").filter(has_text="Cobro ficticio")).to_be_visible()
    click(page, "receive")
    expect(page.locator("#f-account")).to_have_value("itau")
    page.locator("#f-account").select_option("bnf")
    submit(page)
    expect(page.locator("#app .row").filter(has_text="Cobro ficticio")).to_have_count(0)
    click(page, "tab", "Inicio")
    balance(page, 3600000)

    click(page, "account-detail", "bnf")
    click(page, "transfer", "bnf")
    expect(page.locator("#f-account")).to_have_value("bnf")
    page.locator("#f-to").select_option("itau")
    page.locator("#f-amount").fill("140000")
    submit(page)
    expect(page.locator("#app .row").filter(has_text="Transferencias enviadas")).to_contain_text("140.000")
    expect(page.locator("#app .row").filter(has_text="Ingresos").first).to_contain_text("90.000")
    click(page, "account-reconcile", "bnf")
    page.locator("#f-amount").fill("955000")
    submit(page)
    expect(page.locator(".account-face")).to_contain_text("Conciliada hoy")
    expect(page.locator("#app .row").filter(has_text="Diferencia registrada")).to_contain_text("5.000")
    if screenshots:
        page.screenshot(path=screenshots / "cuenta-detalle.png")
    click(page, "tab", "Inicio")
    balance(page, 3605000)

    # Preferences and accounting data are restored from IndexedDB while still offline.
    page.reload()
    balance(page, 3605000)
    assert titles(page)[:2] == ["itau","bnf"] and len(titles(page)) == 7
    updated = finance_export(page)
    assert len(updated["accounts"]) == len(prior_book["accounts"])
    assert [a["id"] for a in updated["accounts"]] == [a["id"] for a in prior_book["accounts"]]
    assert [a["openingBalance"] for a in updated["accounts"]] == [a["openingBalance"] for a in prior_book["accounts"]]
    assert len(updated["transactions"]) == 5 and updated["loans"] == prior_book["loans"]
    assert updated["transactions"][:2] == prior_book["transactions"]
    income, transfer, adjustment = updated["transactions"][2:]
    assert income["accountId"] == "bnf" and income["amount"] == 90000
    assert transfer["type"] == "transfer" and transfer["toAccountId"] == "itau"
    assert adjustment["adjustment"] and adjustment["amount"] == 5000
    assert updated["incomes"]["scheduled"][0]["accountId"] == "itau"
    assert updated["accounts"][-1]["artwork"].startswith("data:image/jpeg;base64,")
    assert private_export(page) == prior_catalog
    click(page, "tab", "Más")
    click(page, "settings")
    click(page, "appearance")
    page.locator("#f-textSize").select_option("large")
    page.locator("#f-theme").select_option("dark")
    submit(page)
    for width in [320,360,390,412,430,1280]:
        page.set_viewport_size({"width":width,"height":850})
        show_accounts(page)
        check_layout(page,"Cuentas",width)
        page.locator('[data-act="account-detail"][data-id="comecipar"]').tap()
        expect(page.locator(".account-skin-comecipar")).to_be_visible()
        expect(page.get_by_text("Préstamo Comecipar ficticio",exact=True)).to_have_count(0)
        check_layout(page,"Detalle",width)
    assert not outside, outside
    assert not errors, errors
    context.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--screenshots",type=Path)
    options=parser.parse_args()
    if options.screenshots:
        options.screenshots.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory() as directory,sync_playwright() as playwright:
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
    print("Cuentas: migración V2.4, plantillas, ingreso confirmado, transferencias, conciliación y persistencia offline verificados")


if __name__=="__main__":
    main()
