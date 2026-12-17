"""Fictional V2.4 to V2.5 upgrade, local A4 export and mobile planning."""
import argparse
import json
import shutil
import subprocess
import tempfile
from datetime import datetime, timedelta, timezone
from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from playwright.sync_api import expect, sync_playwright
from browser_smoke import ROOT, balance, click, submit, upload, wait_for
from browser_v24 import UpgradeHandler, asset_list, check_layout
from browser_wallet import finance_export, private_export

BASELINE = "38920ea"


def run(browser,url,site,output):
    ctx=browser.new_context(viewport={"width":360,"height":800},has_touch=True,is_mobile=True)
    page=ctx.new_page()
    errors=[]
    page.on("pageerror",lambda e:errors.append(str(e)))
    page.on("dialog",lambda dialog:dialog.accept())
    page.goto(url)
    wait_for(page,"navigator.serviceWorker.controller !== null")
    today=page.evaluate("new Intl.DateTimeFormat('en-CA',{timeZone:'America/Asuncion'}).format(new Date())")
    book=json.loads((ROOT/"demo.json").read_text())
    book["metadata"]["cutoffDate"]=today
    book["accounts"].append({"id":"caja","name":"Caja ficticia","openingBalance":88000,"favorite":True})
    book["accounts"][0]["favorite"]=True
    book["transactions"]=[{"id":"compra","amount":4000,"type":"expense","accountId":"demo","date":today,"category":"Alimentación","budgetId":"cotidiano"},
                          {"id":"anterior","type":"expense","amount":3000,"cardId":"fiction-card","cardAction":"purchase",
                           "affectsBalance":False,"reconciliationOnly":True,"cardCycle":today[:7],"date":today,"cardDueDate":today}]
    book["incomes"]["scheduled"]=[{"id":"turnos","name":"Turnos ficticios","amount":20000,"date":today}]
    book["budgets"]=[{"id":"cotidiano","name":"Alimentación","amount":90000,"maxAmount":120000,"period":today[:7],"protected":True}]
    book["goals"]=[{"id":"res","name":"Objetivo reservado ficticio","private":True,"amount":55555}]
    book["planning"]={"version":1,"unknownExtension":{"preserve":True}}
    upload(page,"#import",book)
    balance(page,1084000)
    before=finance_export(page)
    catalog=private_export(page)
    for name in asset_list():
        shutil.copy(ROOT/name,site/name)
    page.evaluate("async () => (await navigator.serviceWorker.ready).update()")
    wait_for(page,"caches.keys().then(keys=>keys.some(k=>k.endsWith(':19'))&&!keys.some(k=>k.endsWith(':12')))")
    ctx.set_offline(True)
    page.reload()
    balance(page,1084000)
    after=finance_export(page)
    adjusted=after["transactions"][1]
    assert adjusted["cardAction"]=="ledger_adjustment" and adjusted["originalCardAction"]=="purchase"
    adjusted["cardAction"]=adjusted.pop("originalCardAction")
    assert before==after and private_export(page)==catalog
    click(page,"tab","Más")
    click(page,"expected")
    click(page,"plan-income","turnos")
    page.locator("#f-invoice").fill("18000")
    submit(page)
    expect(page.locator("main")).to_contain_text("18.000")
    click(page,"tab","Inicio")
    balance(page,1084000)
    click(page,"spending-details")
    expect(page.locator("#modal .row").filter(has_text="Gastado hoy")).to_contain_text("4.000")
    page.locator("#close").click()
    page.get_by_text("Movimientos recientes",exact=True).click()
    click(page,"tx-edit","compra")
    page.locator("#f-amount").fill("10450")
    page.locator("#f-category").select_option("Otros")
    page.locator("#submit").click()
    expect(page.locator("#tx-impact")).to_contain_text("10.450")
    expect(page.locator("#tx-impact")).to_contain_text("-6.450")
    page.locator("#close").click()
    balance(page,1084000)
    click(page,"tx-edit","compra")
    page.locator("#f-amount").fill("10450")
    page.locator("#f-category").select_option("Otros")
    page.locator("#submit").click()
    submit(page)
    balance(page,1077550)
    click(page,"spending-details")
    expect(page.locator("#modal .row").filter(has_text="Gastado hoy")).to_contain_text("10.450")
    page.locator("#close").click()
    page.get_by_text("Movimientos recientes",exact=True).click()
    click(page,"tx-revert","compra")
    submit(page)
    balance(page,1084000)
    for width in (320,390,1280):
        page.set_viewport_size({"width":width,"height":850})
        check_layout(page,"Inicio",width)
    page.set_viewport_size({"width":390,"height":850})
    if output:
        page.evaluate("window.scrollTo(0,0)")
        page.screenshot(path=output/"inicio-movil.png")
    click(page,"tab","Planificación")
    check_layout(page,"Planificación",390)
    if output:
        page.screenshot(path=output/"planificacion.png")
    click(page,"plan-months")
    expect(page.locator("#modal")).to_contain_text("Saldos mensuales")
    submit(page)
    click(page,"tab","Más")
    click(page,"goals")
    click(page,"plan-finance")
    page.locator("#f-mode").select_option("mixed")
    page.locator("#f-card").select_option("fiction-card")
    page.locator("#f-price").fill("50000")
    page.locator("#f-total").fill("53001")
    page.locator("#f-down").fill("10000")
    page.locator("#f-count").fill("3")
    page.locator("#submit").click()
    expect(page.locator("#goal-finance-preview")).to_contain_text("Crédito después")
    expect(page.locator("#goal-finance-preview")).to_contain_text("14.335")
    expect(page.locator("#goal-record")).to_have_text("Registrar compra realizada")
    if output:
        page.locator("#goal-finance-preview h2").first.scroll_into_view_if_needed()
        page.screenshot(path=output/"financiacion-movil.png")
    page.locator("#close").click()
    click(page,"tab","Inicio")
    balance(page,1084000)
    click(page,"tab","Más")
    click(page,"goals")
    click(page,"plan-finance")
    page.locator("#f-mode").select_option("mixed")
    page.locator("#f-card").select_option("fiction-card")
    page.locator("#f-price").fill("50000")
    page.locator("#f-total").fill("53001")
    page.locator("#f-down").fill("10000")
    page.locator("#f-count").fill("3")
    page.locator("#submit").click()
    page.locator("#goal-record").click()
    expect(page.locator("main")).to_contain_text("Capital financiado pendiente")
    click(page,"tab","Inicio")
    balance(page,1074000)
    exported=finance_export(page)
    purchased=[t for t in exported["transactions"] if t.get("goalPurchaseId")]
    assert len(purchased)==2
    assert sum(t["amount"] for t in purchased)==53001
    assert sum(t["amount"] for t in purchased if t.get("affectsBalance"))==10000
    upload(page,"#import",exported)
    expect(page.locator("#import")).to_have_js_property("value", "")
    page.reload()
    balance(page,1074000)
    assert finance_export(page)==exported
    click(page,"tab","Tarjetas")
    click(page,"card-detail","fiction-card")
    click(page,"plan-settle","fiction-card")
    page.locator("#f-amount").fill("13000")
    submit(page)
    click(page,"tab","Inicio")
    balance(page,1061000)
    click(page,"tab","Más")
    click(page,"goals")
    expect(page.locator("main")).to_contain_text("Cuotas efectivamente abonadas")
    expect(page.locator("main").locator(".row").filter(has_text="Cuotas efectivamente abonadas")).to_contain_text("10.000")
    click(page,"tab","Más")
    click(page,"tab","Informes")
    click(page,"report-config")
    submit(page)
    expect(page.locator("#report-preview")).not_to_contain_text("Objetivo reservado")
    with page.expect_download() as pending:
        click(page,"report-pdf")
    pdf=Path(pending.value.path())
    assert pdf.read_bytes().startswith(b"%PDF")
    assert "Objetivo reservado" not in page.locator("#report-preview").inner_text()
    assert "53.001" not in page.locator("#report-preview").inner_text()
    if output:
        shutil.copy(pdf,output/"informe-ficticio.pdf")
    click(page,"tab","Inicio")
    tomorrow=datetime.fromisoformat(today).replace(hour=12,tzinfo=timezone.utc)+timedelta(days=1)
    page.clock.set_fixed_time(tomorrow)
    page.evaluate("window.dispatchEvent(new Event('focus'))")
    click(page,"spending-details")
    expect(page.locator("#modal .row").filter(has_text="Gastado hoy")).to_contain_text("0 ₲")
    page.locator("#close").click()
    assert not errors,errors
    ctx.close()


if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--output",type=Path)
    args=parser.parse_args()
    if args.output:
        args.output.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory() as folder,sync_playwright() as driver:
        root=Path(folder)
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
    print("V2.5: migración, edición y reversión, gasto cotidiano, financiación y PDF offline verificados.")
