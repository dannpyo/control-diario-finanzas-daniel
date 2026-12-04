"""Visual refresh acceptance tests with a wholly fictional portfolio."""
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

from browser_accounts import show_accounts, titles
from browser_smoke import ROOT, balance, click, submit, upload, wait_for
from browser_v24 import UpgradeHandler, asset_list, check_layout
from browser_wallet import finance_export, private_export

BASELINE = "871f591"


def check_buttons(page):
    broken = page.locator("main button:visible").evaluate_all(r"""buttons => buttons.flatMap(button => {
        if (button.getBoundingClientRect().height < 43.5 || button.scrollWidth > button.clientWidth + 2) {
            return [button.textContent.trim()];
        }
        const tree = document.createTreeWalker(button, NodeFilter.SHOW_TEXT);
        for (let node = tree.nextNode(); node; node = tree.nextNode()) {
            for (const word of node.textContent.matchAll(/[^\s/]{3,}/g)) {
                const range = document.createRange();
                range.setStart(node, word.index);
                range.setEnd(node, word.index + word[0].length);
                if (range.getClientRects().length > 1) return [button.textContent.trim()];
            }
        }
        return [];
    })""")
    assert not broken, broken


def backup_catalog(page, profile):
    click(page, "tab", "Más")
    click(page, "promos")
    upload(page, "#promo-import-file", profile)
    expect(page.get_by_role("heading", name="Restaurar respaldo privado de promociones")).to_be_visible()
    submit(page)


def run(browser, url, site, screenshots, samsung):
    context = browser.new_context(**{**samsung, "viewport": {"width":360,"height":850}})
    page = context.new_page()
    errors, outside = [], []
    context.on("request",lambda r:outside.append(r.url) if not r.url.startswith(url) else None)
    page.on("pageerror",lambda error:errors.append(str(error)))
    page.on("dialog",lambda dialog:dialog.accept())
    page.goto(url)
    wait_for(page,"navigator.serviceWorker.controller !== null")
    today = page.evaluate("new Intl.DateTimeFormat('en-CA',{timeZone:'America/Asuncion'}).format(new Date())")
    book = json.loads((ROOT / "demo.json").read_text())
    sample = json.loads((ROOT / "wallet-demo.json").read_text())
    book["metadata"].update(cutoffDate=today,id="fiction-refresh-test")
    book["accounts"] = list(reversed(sample["accounts"]))
    book["accounts"][0]["displayOrder"] = 0
    book["accounts"][1]["displayOrder"] = 0
    book["cards"] = sample["cards"]
    book["cards"][0]["last4"] = "0042"
    book["obligations"] = [
        {"id":"review","name":"Servicio de mantenimiento preventivo de ejemplo","amount":90000,
         "dueDate":today,"essential":True},
        {"id":"big","name":"Obligación de referencia con un importe largo","amount":12000000,"dueDate":today}
    ]
    upload(page,"#import",book)
    balance(page,1000000)
    catalog = {"schemaVersion":"promociones_respaldo_privado_v1","catalog":{
        **json.loads((ROOT/"promotions-demo.json").read_text()),"history":[],"debitCards":[{**card,"id":"imported-"+card["id"]} for card in sample["debitCards"]]
    }}
    backup_catalog(page,catalog)
    original = finance_export(page)
    prior_debit = private_export(page)
    assert len(prior_debit["catalog"]["debitCards"]) == 2

    for filename in asset_list():
        shutil.copy(ROOT / filename,site / filename)
    page.evaluate("async () => (await navigator.serviceWorker.ready).update()")
    wait_for(page,"caches.keys().then(keys=>keys.some(k=>k.endsWith(':11'))&&!keys.some(k=>k.endsWith(':9')))")
    context.set_offline(True)
    page.reload()
    balance(page,1000000)
    assert finance_export(page) == original
    assert private_export(page) == prior_debit
    show_accounts(page)
    assert titles(page) == ["demo","demo-itau","demo-comecipar","demo-continental","demo-eko","demo-cash","demo-other"]
    expect(page.locator(".accounts-summary")).to_contain_text("1.000.000")
    expect(page.locator(".account-skin-eko svg.wallet-motif")).to_have_count(1)
    expect(page.locator(".account-skin-comecipar .account-symbols svg")).to_have_count(2)
    click(page,"account-edit","demo-eko")
    expect(page.get_by_role("dialog",name="Editar cuenta")).to_be_visible()
    page.locator("#close").click()
    for width in [320,360,390,412,430,1280]:
        page.set_viewport_size({"width":width,"height":860})
        check_layout(page,"Cuentas",width)
        check_buttons(page)
    if screenshots:
        page.screenshot(scale="css",path=screenshots/"cuentas.png")
    click(page,"tab","Tarjetas")
    expect(page.locator(".wallet-grid .wallet-debit")).to_have_count(2)
    expect(page.locator(".wallet-grid .wallet-credit")).to_have_count(4)
    expect(page.locator(".wallet-grid .wallet-bnf-visa .wallet-suffix")).to_have_text("•••• 0042")
    expect(page.locator(".wallet-grid .wallet-basa-mastercard")).to_contain_text("Afinidad Farmacenter")
    expect(page.locator(".wallet-grid .wallet-eko-debit")).to_contain_text("80.000")
    expect(page.locator(".wallet-grid .wallet-itau-debit")).to_contain_text("200.000")
    if screenshots:
        page.screenshot(scale="css",path=screenshots/"tarjetas.png")
    click(page,"wallet-filter","debit")
    expect(page.locator(".wallet-grid .wallet-debit")).to_have_count(2)
    expect(page.locator(".wallet-grid .wallet-credit")).to_have_count(0)
    click(page,"debit-detail","imported-demo-debit-eko")
    expect(page.locator("#app .row").filter(has_text="Cuenta Eko")).to_contain_text("80.000")

    click(page,"tab","Obligaciones")
    for width in [320,360,390,412,430,1280]:
        page.set_viewport_size({"width":width,"height":880})
        check_layout(page,"Obligaciones",width)
        check_buttons(page)
    page.set_viewport_size({"width":360,"height":850})
    obligation = page.locator(".obligation-item").filter(has_text="mantenimiento preventivo")
    expect(obligation.get_by_role("button",name="Registrar pago")).to_be_visible()
    expect(obligation.get_by_role("button",name="Reservar")).to_be_visible()
    expect(obligation.get_by_role("button",name="Editar / posponer")).to_be_visible()
    if screenshots:
        page.screenshot(scale="css",path=screenshots/"obligaciones.png")

    click(page,"reserve","review")
    page.locator("#f-amount").fill("90000")
    submit(page)
    click(page,"tab","Inicio")
    balance(page,1000000)
    click(page,"tab","Obligaciones")
    click(page,"ob-detail","review")
    click(page,"ob-edit","review")
    page.locator("#f-name").fill("Servicio editado de ejemplo")
    submit(page)
    click(page,"ob-plan","review")
    page.locator("#f-date").fill(today)
    submit(page)
    click(page,"ob-list")
    click(page,"pay","review")
    page.locator("#f-account").select_option("demo")
    submit(page)
    click(page,"tab","Inicio")
    balance(page,910000)
    after = finance_export(page)
    assert len(after["transactions"]) == 1
    assert after["transactions"][0]["obligationId"] == "review"
    assert any(r["targetId"] == "review" for r in after["reserves"])

    # Keep the imported debit catalogue, clear only this fictional book and use the demo action.
    click(page,"tab","Más")
    click(page,"settings")
    page.get_by_text("Administrar datos locales",exact=True).click()
    click(page,"reset")
    expect(page.get_by_role("heading",name="Bienvenido")).to_be_visible()
    click(page,"demo")
    balance(page,1000000)
    click(page,"tab","Tarjetas")
    click(page,"wallet-filter","all")
    expect(page.locator(".wallet-grid .wallet-face")).to_have_count(6)
    expect(page.locator(".wallet-grid .wallet-debit")).to_have_count(2)
    assert private_export(page) == prior_debit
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
        samsung={**playwright.devices["Galaxy S9+"]}
        samsung.pop("default_browser_type",None)
        with ThreadingHTTPServer(("127.0.0.1",0),partial(UpgradeHandler,directory=root)) as server:
            Thread(target=server.serve_forever,daemon=True).start()
            browser=playwright.chromium.launch(executable_path=shutil.which("chromium"))
            try:
                run(browser,f"http://127.0.0.1:{server.server_port}/{site.name}/",site,args.screenshots,samsung)
            finally:
                browser.close()
                server.shutdown()
    print("UI V2.4: cuentas, débitos, botones y obligaciones verificados offline en Chromium con perfil Samsung")


if __name__=="__main__":
    main()
