"""Budget administration and purchase cancellation with fictional data, offline."""
import functools
import http.server
import json
import tempfile
import threading

from playwright.sync_api import expect, sync_playwright
from browser_smoke import ROOT, QuietHandler, balance, click, submit, upload, wait_for
from browser_wallet import finance_export


def run(page, url):
    page.on("dialog", lambda dialog: dialog.accept())
    page.goto(url)
    wait_for(page, "navigator.serviceWorker.controller !== null")
    page.context.set_offline(True)
    date=page.evaluate("new Intl.DateTimeFormat('en-CA',{timeZone:'America/Asuncion'}).format(new Date())")
    b=json.loads((ROOT/"demo.json").read_text())
    b["metadata"]["cutoffDate"]=date
    card=b["cards"][0]
    card["currentDebt"]=100000
    b["budgets"]=[{"id":"food","name":"Alimentación ficticia","amount":50000,"protected":True,"period":date[:7]},
                  {"id":"empty","name":"Presupuesto vacío","amount":10000,"protected":True,"period":date[:7]}]
    old={"id":"previous","cardAction":"payment","cardId":card["id"],"obligationId":card["id"],
         "amount":100000,"type":"expense","accountId":"demo","date":date}
    b["transactions"]=[old]
    upload(page,"#import",b)
    balance(page,900000)
    click(page,"tab","Tarjetas")
    click(page,"card-detail",card["id"])
    click(page,"card-buy",card["id"])
    page.locator("#f-amount").fill("25000")
    page.locator("#f-budget").select_option("food")
    submit(page)
    with_buy=finance_export(page)
    purchase=with_buy["transactions"][-1]["id"]
    click(page,"tab","Tarjetas")
    click(page,"card-detail",card["id"])
    click(page,"plan-settle",card["id"])
    submit(page)
    snapshot=finance_export(page)
    payment=snapshot["transactions"][-1]["id"]
    click(page,"tab","Movimientos")
    click(page,"undo",payment)
    click(page,"undo",purchase)
    click(page,"tab","Inicio")
    balance(page,900000)

    click(page,"tab","Más")
    click(page,"tab","Presupuestos")
    click(page,"budget","food")
    expect(page.locator("#modal [data-act=budget-delete]")).to_have_count(0)
    click(page,"budget-archive-series")
    click(page,"budget-filter")
    click(page,"budget","food")
    expect(page.locator("#modal")).to_contain_text("Presupuesto archivado")
    click(page,"budget-resume-series")
    click(page,"budget-filter")
    click(page,"budget","food")
    click(page,"budget-archive")
    click(page,"budget","empty")
    click(page,"budget-delete")
    result=finance_export(page)
    assert result["transactions"][0]==old
    assert len(result["transactions"])==3
    assert all(t["voided"] for t in result["transactions"][1:])
    assert len(result["budgets"])==1 and result["budgets"][0]["archived"]
    upload(page,"#import",result)
    expect(page.locator("#import")).to_have_js_property("value","")
    assert finance_export(page)==result


if __name__=="__main__":
    with sync_playwright() as driver:
        server=http.server.ThreadingHTTPServer(("127.0.0.1",0),functools.partial(QuietHandler,directory=ROOT))
        threading.Thread(target=server.serve_forever,daemon=True).start()
        try:
            browser=driver.chromium.launch(executable_path="/usr/bin/chromium")
            run(browser.new_page(),f"http://127.0.0.1:{server.server_port}/")
            browser.close()
        finally:
            server.shutdown()
    print("V2.5.3: liquidación anterior intacta, anulación, archivo, reactivación y respaldo verificados.")
