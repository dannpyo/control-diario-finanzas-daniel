"""Bank promotion search and offline upgrade with fictional campaigns."""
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

from browser_smoke import ROOT, balance, click, export_json, submit, upload, wait_for
from browser_ui_refresh import check_buttons
from browser_v24 import UpgradeHandler, asset_list, check_layout
from browser_wallet import finance_export, private_export

BASELINE = "76a0206"


def open_promos(page):
    click(page, "tab", "Más")
    click(page, "promos")


def ids(page):
    return page.locator(".promo-result-trigger").evaluate_all("items => items.map(item => item.dataset.id)")


def run(browser, url, site, screenshots):
    context = browser.new_context(viewport={"width": 390, "height": 850}, is_mobile=True, has_touch=True)
    page = context.new_page()
    errors, outside = [], []
    context.on("request", lambda r: outside.append(r.url) if not r.url.startswith(url) else None)
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("dialog", lambda dialog: dialog.accept())
    page.goto(url)
    wait_for(page, "navigator.serviceWorker.controller !== null")
    dates = page.evaluate("""() => {
        const fmt=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Asuncion'});
        const now=Date.now();
        return [0,1,10].map(offset=>fmt.format(new Date(now+offset*864e5)));
    }""")
    today, tomorrow, end = dates
    book = json.loads((ROOT / "demo.json").read_text())
    book["metadata"]["cutoffDate"] = today
    book["cards"][0].update(brand="Visa")
    upload(page, "#import", book)
    balance(page, 1000000)
    original = finance_export(page)
    bank = "Banco ficticio"
    fixed = {
        "bank": bank, "type": "rebate", "paymentMethod": "both", "percent": 20, "creditDays": 5,
        "eligibleBrands": ["Visa"], "capScope": "customer", "monthlyCap": 50000,
        "startDate": today, "endDate": end, "verification": "verified"
    }
    offers = [
        {**fixed, "id": "optica", "merchant": "Óptica Aurora ficticia", "category": "Ópticas", "products": ["Lentes antirreflejo"],
         "branches": ["Ñu Guasú"], "keywords": ["Monturas"]},
        {**fixed, "id": "pharma", "merchant": "Farmacia Alba ficticia", "category": "Medicamentos", "paymentMethod": "debit"},
        {**fixed, "id": "market", "merchant": "Mercado Abedul ficticio", "category": "Mayoristas",
         "type": "discount", "percent": 12, "paymentMethod": "credit", "monthlyCap": 8000},
        {**fixed, "id": "market-cap", "merchant": "Despensa Acerola ficticia", "category": "Despensas",
         "type": "discount", "percent": 5, "paymentMethod": "credit", "monthlyCap": 60000},
        {**fixed, "id": "food", "merchant": "Cafetería Acuario ficticia", "category": "Restaurantes", "startDate": tomorrow},
        {**fixed, "id": "ambiguous", "merchant": "Comercio sin rubro ficticio", "category": None, "verification": "pending",
         "maxAdvertisedPercent": 40, "percent": None},
        {**fixed, "id": "other-bank", "bank": "Otro banco ficticio", "merchant": "Viajes Brújula ficticio", "category": "Agencias de viajes"}
    ]
    catalog = {
        "schemaVersion": "promociones_v1", "banks": [bank, "Otro banco ficticio"], "sources": [], "promotions": offers,
        "debitCards": [{"id":"debit-ficticio", "name":"Débito ficticio", "bank":bank, "brand":"Visa", "accountId":"demo"}],
        "history": []
    }
    open_promos(page)
    upload(page,"#promo-import-file",{"schemaVersion":"promociones_respaldo_privado_v1","catalog":catalog})
    expect(page.get_by_role("heading",name="Restaurar respaldo privado de promociones")).to_be_visible()
    submit(page)
    before = private_export(page)

    for filename in asset_list():
        shutil.copy(ROOT / filename,site / filename)
    page.evaluate("async () => (await navigator.serviceWorker.ready).update()")
    wait_for(page,"caches.keys().then(keys=>keys.some(k=>k.endsWith(':11'))&&!keys.some(k=>k.endsWith(':10')))")
    context.set_offline(True)
    page.reload()
    balance(page,1000000)
    assert finance_export(page)==original and private_export(page)==before
    open_promos(page)
    expect(page.locator("#promo-count")).to_have_text("6 promociones")
    search=page.locator("#promo-query")
    search.fill("OPTICA nu guasu antirreflejo")
    expect(page.locator("#promo-count")).to_have_text("1 promoción")
    expect(search).to_be_focused()
    assert ids(page)==["optica"]
    click(page,"promo-clear")
    expect(page.locator("#promo-count")).to_have_text("7 promociones")
    page.locator('[data-promo-filter="onlyMine"]').check()
    expect(page.locator("#promo-count")).to_have_text("6 promociones")
    page.locator('#promo-card-filter').select_option("debit:debit-ficticio")
    click(page,"promo-category","pharmacy")
    expect(page.locator("#promo-count")).to_have_text("1 promoción")
    expect(page.locator("#promo-subcategory-filter option").last).to_have_text("Medicamentos")
    assert ids(page)==["pharma"]

    click(page,"promo-clear")
    click(page,"promo-detail","ambiguous")
    expect(page.locator("#modal")).to_contain_text("Hasta 40 % anunciado")
    click(page,"promo-classify","ambiguous")
    page.locator("#f-classification").select_option("education")
    page.locator("#f-subcategory").fill("Cursos ficticios")
    submit(page)
    updated=private_export(page)
    assert updated["catalog"]["categoryOverrides"]["ambiguous"]=={"category":"education","subcategory":"Cursos ficticios"}
    assert updated["catalog"]["promotions"]==before["catalog"]["promotions"]
    assert "categoryOverrides" not in export_json(page,"promo-export")
    page.reload()
    balance(page,1000000)
    open_promos(page)
    click(page,"promo-category","education")
    assert ids(page)==["ambiguous"]

    click(page,"promo-category","grocery")
    click(page,"promo-compare")
    page.locator("#f-amount").fill("200000")
    submit(page)
    expect(page.locator("#promo-comparison")).to_contain_text("10.000")
    expect(page.locator("#promo-comparison")).to_contain_text("Reserva necesaria")
    page.locator("#promo-sort-filter").select_option("saving")
    assert ids(page)==["market-cap","market"]

    # New documentary imports classify on arrival without losing manual corrections or debit profiles.
    new = {**fixed,"id":"fuel","merchant":"Estación Boreal ficticia","category":"Estaciones de servicio"}
    upload(page,"#promo-import-file",{"schemaVersion":"promociones_v1","banks":[bank],"sources":[],"promotions":[new]})
    expect(page.get_by_role("heading",name="Vista previa de importación")).to_be_visible()
    submit(page)
    click(page,"promo-clear")
    click(page,"promo-category","fuel")
    assert ids(page)==["fuel"]
    assert private_export(page)["catalog"]["debitCards"]==before["catalog"]["debitCards"]
    assert finance_export(page)==original
    open_promos(page)
    click(page,"promo-clear")
    for width in [320,360,390,412,430,1280]:
        page.set_viewport_size({"width":width,"height":880})
        check_layout(page,"Promociones",width)
        check_buttons(page)
        if screenshots and width==1280:
            page.screenshot(scale="css",path=screenshots/"promociones.png")
    if screenshots:
        page.set_viewport_size({"width":390,"height":850})
        page.locator("#promo-query").fill("farma")
        page.locator(".promo-categories summary").click()
        page.screenshot(scale="css",path=screenshots/"buscador-movil.png")
    assert not outside,outside
    assert not errors,errors
    context.close()


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--screenshots",type=Path)
    args=parser.parse_args()
    if args.screenshots:
        args.screenshots.mkdir(parents=True,exist_ok=True)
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
                run(browser,f"http://127.0.0.1:{server.server_port}/{site.name}/",site,args.screenshots)
            finally:
                browser.close()
                server.shutdown()
    print("Promociones: búsqueda, clasificación, filtros, comparación, importación y persistencia offline verificadas")


if __name__=="__main__":
    main()
