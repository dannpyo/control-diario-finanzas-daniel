"""Upgrade the previous release in place and exercise memberships offline."""
import json
import shutil
import subprocess
import tempfile
from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from playwright.sync_api import expect, sync_playwright

from browser_promo_search import open_promos
from browser_smoke import ROOT, balance, click, export_json, submit, upload, wait_for
from browser_v24 import UpgradeHandler, asset_list
from browser_wallet import finance_export, private_export

BASELINE = "0c49a55"


def run(browser, url, site):
    context = browser.new_context(viewport={"width": 360, "height": 820}, is_mobile=True, has_touch=True)
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("dialog", lambda dialog: dialog.accept())
    page.goto(url)
    wait_for(page, "navigator.serviceWorker.controller !== null")
    day = page.evaluate("new Intl.DateTimeFormat('en-CA',{timeZone:'America/Asuncion'}).format(new Date())")
    book = json.loads((ROOT / "demo.json").read_text())
    book["metadata"]["cutoffDate"] = day
    book["cards"] = []
    book["transactions"] = [{"id":"anterior","type":"expense","amount":5000,"accountId":"demo","date":day,
                             "historical":False,"affectsBalance":True,"description":"Compra ficticia"}]
    upload(page, "#import", book)
    balance(page, 995000)
    original = finance_export(page)
    assert original["transactions"][0]["id"] == "anterior"
    open_promos(page)
    upload(page, "#promo-import-file", json.loads((ROOT / "promotions-demo.json").read_text()))
    expect(page.get_by_role("heading", name="Vista previa de importación")).to_be_visible()
    submit(page)
    previous = private_export(page)

    for name in asset_list():
        shutil.copy(ROOT / name, site / name)
    page.evaluate("async () => (await navigator.serviceWorker.ready).update()")
    wait_for(page,"caches.keys().then(keys=>keys.some(k=>k.endsWith(':22'))&&!keys.some(k=>k.endsWith(':11')))")
    context.set_offline(True)
    page.reload()
    balance(page,995000)
    assert finance_export(page) == original and private_export(page) == previous
    open_promos(page)
    click(page,"promo-member-edit")
    page.locator("#f-category").fill("General")
    page.locator("#f-fee").fill("20000")
    submit(page)

    p = {"id":"socio-cine","providerId":"club-olimpia","merchant":"Cine ficticio","type":"discount","percent":10,
         "startDate":day,"endDate":day,"noCapsConfirmed":True,"verification":"verified","source":"Documento ficticio"}
    upload(page,"#promo-import-file",{"schemaVersion":"promociones_v1","banks":[],"sources":[],"promotions":[p]})
    expect(page.get_by_role("heading", name="Vista previa de importación")).to_be_visible()
    submit(page)
    page.locator("#promo-provider-filter").select_option("club-olimpia")
    expect(page.locator("#promo-count")).to_have_text("1 promoción")
    click(page,"promo-compare")
    page.locator("#f-amount").fill("100000")
    submit(page)
    expect(page.locator("#promo-comparison")).to_contain_text("10.000")
    click(page,"promo-detail",p["id"])
    click(page,"promo-member-discount",p["id"])
    page.locator("#f-amount").fill("8000")
    page.locator("#f-ref").fill("comprobante-ficticio")
    submit(page)
    click(page,"promo-member-fee")
    submit(page)
    page.reload()
    balance(page,995000)
    open_promos(page)
    net = page.locator(".row").filter(has_text="Ahorro neto de membresías")
    expect(net.first).to_contain_text("-12.000")
    after = private_export(page)
    assert len(after["catalog"]["memberEntries"]) == 2
    assert len(after["catalog"]["promotions"]) == len(previous["catalog"]["promotions"])+1
    assert "memberEntries" not in export_json(page,"promo-export")
    upload(page,"#promo-import-file",after)
    expect(page.get_by_role("heading",name="Restaurar respaldo privado de promociones")).to_be_visible()
    submit(page)
    assert private_export(page) == after
    click(page,"tab","Más")
    click(page,"calendar")
    click(page,"calendar-day",day)
    expect(page.locator("#modal")).to_contain_text("Cine ficticio")
    submit(page)
    assert finance_export(page) == original
    assert not errors, errors
    context.close()


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as folder, sync_playwright() as driver:
        root = Path(folder)
        site = root / "control-diario-finanzas-daniel"
        site.mkdir()
        for name in asset_list(BASELINE):
            (site/name).write_bytes(subprocess.check_output(["git","show",f"{BASELINE}:{name}"],cwd=ROOT))
        with ThreadingHTTPServer(("127.0.0.1",0),partial(UpgradeHandler,directory=root)) as server:
            Thread(target=server.serve_forever,daemon=True).start()
            browser = driver.chromium.launch(executable_path=shutil.which("chromium"))
            try:
                run(browser,f"http://127.0.0.1:{server.server_port}/{site.name}/",site)
            finally:
                browser.close()
                server.shutdown()
    print("Membresías: migración desde V2.4, libro intacto, calendario, comparador, ahorro y respaldo offline verificados.")
