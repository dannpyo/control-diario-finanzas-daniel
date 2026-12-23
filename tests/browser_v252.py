"""Fictional V2.5.1 upgrade and acceptance amounts for daily and weekly spending."""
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

BASELINE = "cb57924"


def run(browser, url, site, output):
    ctx = browser.new_context(viewport={"width":390,"height":850},is_mobile=True,has_touch=True)
    page = ctx.new_page()
    page.clock.set_fixed_time(datetime(2026,12,9,18,tzinfo=timezone.utc))
    errors=[]
    page.on("pageerror",lambda error:errors.append(str(error)))
    page.on("dialog",lambda dialog:dialog.accept())
    page.goto(url)
    wait_for(page,"navigator.serviceWorker.controller !== null")
    book=json.loads((ROOT/"demo.json").read_text())
    book["metadata"]["cutoffDate"]="2026-12-01"
    book["accounts"]=[{"id":"a","name":"Cuenta ficticia","openingBalance":5000000,"favorite":True},
                      {"id":"b","name":"Caja ficticia","openingBalance":20000}]
    book["budgets"]=[{"id":"food","period":"2026-12","name":"Alimentación","amount":1000000,"protected":True},
                     {"id":"other","period":"2026-12","name":"Ocio","amount":50000,"protected":True}]
    book["incomes"]["scheduled"]=[{"id":"pay","name":"Cobro ficticio","date":"2026-12-19","amount":1000000}]
    book["transactions"]=[{"id":"early","type":"expense","description":"Antes de crear el plan","amount":600000,
        "date":"2026-12-09","createdAt":"2026-12-09T09:00:00-03:00","budgetId":"food","accountId":"a"},
        {"id":"late","type":"expense","description":"Después de crear el plan","amount":200000,
         "date":"2026-12-09","createdAt":"2026-12-09T11:00:00-03:00","budgetId":"food","accountId":"a"}]
    book["planning"]={"remainingBudgetMigrationV251":True,"dailyBudgets":{"2026-12":{"ideal":2000000,"max":2400000,
        "asOf":"2026-12-09","remaining":True,"spentAtPlan":600000,"endMode":"income"}}}
    upload(page,"#import",book)
    balance(page,4220000)
    before=finance_export(page)
    promotions=private_export(page)
    for name in asset_list():
        shutil.copy(ROOT/name,site/name)
    page.evaluate("async () => (await navigator.serviceWorker.ready).update()")
    wait_for(page,"caches.keys().then(keys=>keys.some(k=>k.endsWith(':25'))&&!keys.some(k=>k.endsWith(':16')))")
    ctx.set_offline(True)
    page.reload()
    balance(page,4220000)
    expect(page.locator(".daily-metric").first).to_contain_text("Planificación pendiente de revisión")
    assert finance_export(page)["transactions"]==before["transactions"]
    assert private_export(page)==promotions
    click(page,"tab","Inicio")
    click(page,"spending-details")
    page.locator("#modal [data-act=daily-plan]").click()
    expect(page.locator("#modal")).to_contain_text("Editar planificación cotidiana")
    page.get_by_text("Consumo ya contemplado",exact=True).click()
    page.get_by_label("Antes de crear el plan",exact=False).check()
    page.get_by_label("Ocio",exact=True).uncheck()
    page.locator("#submit").click()
    expect(page.locator("#daily-plan-preview")).to_contain_text("Vista previa")
    expect(page.locator("#daily-plan-preview")).to_contain_text("2.200.000")
    submit(page)
    balance(page,4220000)
    expect(page.locator(".daily-metric").first).to_contain_text("220.000")
    expect(page.locator(".daily-metric").last).to_contain_text("2.200.000")
    expect(page.locator(".daily-metric").last).to_contain_text("Hasta el próximo cobro")
    for width in (320,390,1280):
        page.set_viewport_size({"width":width,"height":850})
        check_layout(page,"Inicio V2.5.2",width)
    page.set_viewport_size({"width":390,"height":850})
    if output:
        page.evaluate("window.scrollTo(0,0)")
        page.screenshot(path=output/"v252-inicio.png")
    click(page,"spending-details")
    expected={"Ideal restante hoy":"180.000","Máximo restante hoy":"220.000",
              "Ideal restante esta semana":"900.000","Máximo restante esta semana":"1.100.000"}
    for label,value in expected.items():
        expect(page.locator("#modal .row").filter(has_text=label)).to_contain_text(value)
    page.locator("#close").click()
    saved=finance_export(page)
    plan=saved["planning"]["dailyBudgets"]["2026-12"]
    assert plan["baselineMovements"]==[{"id":"early","amount":600000}]
    assert plan["consumedAfterPlan"]==200000
    assert saved["transactions"]==before["transactions"]
    upload(page,"#import",saved)
    expect(page.locator("#import")).to_have_js_property("value","")
    assert finance_export(page)==saved
    assert not errors,errors
    ctx.close()


if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--output",type=Path)
    args=parser.parse_args()
    if args.output:
        args.output.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory() as directory,sync_playwright() as driver:
        root=Path(directory)
        site=root/"control-diario-finanzas-daniel"
        site.mkdir()
        for name in asset_list(BASELINE):
            (site/name).write_bytes(subprocess.check_output(["git","show",f"{BASELINE}:{name}"],cwd=ROOT))
        with ThreadingHTTPServer(("127.0.0.1",0),partial(UpgradeHandler,directory=root)) as server:
            Thread(target=server.serve_forever,daemon=True).start()
            browser=driver.chromium.launch(executable_path=shutil.which("chromium"))
            try:
                run(browser,f"http://127.0.0.1:{server.server_port}/{site.name}/",site,args.output)
            finally:
                browser.close()
                server.shutdown()
    print("V2.5.2: actualización, revisión de línea de base y montos exactos verificados offline.")
