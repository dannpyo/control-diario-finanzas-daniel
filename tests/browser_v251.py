"""Exercise migration, review and spending controls offline with fictional data."""
import argparse
import json
import shutil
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

def exercise(browser, url, output):
    ctx=browser.new_context(viewport={"width":360,"height":840},has_touch=True,is_mobile=True)
    page=ctx.new_page()
    page.clock.set_fixed_time(datetime(2026,12,7,17,tzinfo=timezone.utc))
    errors=[]
    page.on("pageerror",lambda e: errors.append(str(e)))
    page.on("dialog",lambda dialog: dialog.accept())
    page.goto(url)
    wait_for(page,"navigator.serviceWorker.controller !== null")
    ctx.set_offline(True)
    fixture=json.loads((ROOT/"tests/fixtures/budget-v251.json").read_text())
    upload(page,"#import",fixture)
    balance(page,304000)
    cards=page.locator(".home-account-grid .account-face")
    expect(cards).to_have_count(2)
    assert cards.first.get_attribute("data-id")=="demo"
    click(page,"spending-details")
    expect(page.locator("#modal").get_by_role("button",name="Cerrar",exact=True)).to_have_count(1)
    expect(page.locator("#modal .row").filter(has_text="Presupuesto cotidiano restante")).to_contain_text("25.000")
    expect(page.locator("#modal")).to_contain_text("Navidad")
    page.locator("#close").click()
    if output:
        page.screenshot(path=output/"v251-inicio.png")
    prior=finance_export(page)
    assert prior["transactions"]==fixture["transactions"]
    assert prior["planning"]["dailyBudgets"]["2026-12"]["spentAtPlan"]==11000
    assert len([b for b in prior["budgets"] if b.get("componentOf")=="daily"])==2
    upload(page,"#import",prior)
    expect(page.locator("#import")).to_have_js_property("value","")
    assert finance_export(page)==prior
    click(page,"tab","Inicio")
    click(page,"budget-review","planned")
    page.locator("#f-overlap").select_option("component")
    submit(page)
    click(page,"tab","Más")
    click(page,"tab","Presupuestos")
    click(page,"daily-plan")
    page.locator("#f-max").fill("32000")
    page.locator("#submit").click()
    expect(page.locator("#daily-plan-preview")).to_contain_text("Vista previa")
    submit(page)
    click(page,"tab","Inicio")
    page.get_by_text("Movimientos recientes",exact=True).click()
    click(page,"tx-edit","Compra posterior")
    page.locator("#f-amount").fill("7000")
    page.locator("#submit").click()
    expect(page.locator("#tx-impact")).to_be_visible()
    submit(page)
    balance(page,302000)
    click(page,"spending-details")
    expect(page.locator("#modal .row").filter(has_text="Presupuesto cotidiano restante")).to_contain_text("23.000")
    page.locator("#close").click()
    for width in (320,390,1280):
        page.set_viewport_size({"width":width,"height":850})
        check_layout(page,"Inicio V2.5.1",width)
    assert not errors,errors
    ctx.close()

if __name__=="__main__":
    p=argparse.ArgumentParser()
    p.add_argument("--output",type=Path)
    options=p.parse_args()
    if options.output:
        options.output.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory() as folder,sync_playwright() as driver:
        site=Path(folder)/"control-diario-finanzas-daniel"
        site.mkdir()
        for name in asset_list():
            shutil.copy(ROOT/name,site/name)
        handler=partial(UpgradeHandler,directory=folder)
        with ThreadingHTTPServer(("127.0.0.1",0),handler) as server:
            Thread(target=server.serve_forever,daemon=True).start()
            browser=driver.chromium.launch(executable_path=shutil.which("chromium"))
            try:
                exercise(browser,f"http://127.0.0.1:{server.server_port}/{site.name}/",options.output)
            finally:
                browser.close()
                server.shutdown()
    print("V2.5.1: migración, revisión de solapamientos, cambio del límite y edición offline verificados.")
