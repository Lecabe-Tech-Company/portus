"""Smoke-test the monitoring workflows against a running Plugway web build."""
import argparse
from datetime import datetime, timedelta, timezone
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import expect, sync_playwright

parser = argparse.ArgumentParser()
parser.add_argument("--origin", default="http://127.0.0.1:8080")
parser.add_argument("--channel", default="msedge")
args = parser.parse_args()
metric = dict(calls=12, errors=2, inTokens=24, outTokens=48, totalTokens=72, avgIn=2, avgOut=4,
              avgTotal=6, p95Out=5, maxOut=8, avgMs=19)
days = [dict(day=day, **metric) for day in ["2026-11-30", "2026-12-01"]]
mcps = [dict(mcp=f"conector-{i}", **dict(metric, calls=14 - i)) for i in range(14)]
tools = [dict(tool=f"ferramenta-{i}", discovery=False, **row) for i, row in enumerate(mcps)]
grants = [dict(id="g", name="Equipe", skillIds=[])]
usage = dict(days=7, totals=dict(**metric, accountTotalTokens="72", errorRate=1/6, p50Ms=12, p95Ms=25),
             byDay=days, topTools=tools[:10], byMcp=mcps, byGrant=[], installations={"ok": 1}, activeGrants=1,
             **{"from": "2026-11-25", "to": "2026-12-01"})
responses = {
    "/api/auth/me": {"user": {"id": "qa", "role": "user", "name": "QA"}},
    "/api/installations": [dict(id="1", name="Local", slug="conector-0", status="ok", transport="http")], "/api/grants": grants,
    "/api/stats/usage": usage,
    "/api/stats/tokens": dict(days=7, totals=dict(**metric, estimatedShare=0), discovery=metric, execution=metric,
                              byDay=days, byTool=tools, byMcp=mcps, mcps=[r["mcp"] for r in mcps]),
}
# Mais chamadas do que a tela busca sozinha (5 páginas de 200), uma a cada 30 segundos.
TOTAL = 1100
now = datetime.now(timezone.utc)
stamp = lambda i: (now - timedelta(seconds=30 * (i + 1))).isoformat(timespec="milliseconds").replace("+00:00", "Z")
stamps = [stamp(i) for i in range(TOTAL)]
log_queries = []


def route_api(route):
    url = urlsplit(route.request.url)
    if url.path == "/api/logs":
        query = parse_qs(url.query)
        log_queries.append(query)
        before = query.get("before", ["9999"])[0]
        limit = int(query["limit"][0])
        assert limit <= 200, "O servidor aceita no máximo 200 por página"
        rows = [i for i, at in enumerate(stamps) if at < before]
        records = [dict(id=str(i), mcp="api", tool=f"call-{i}", status="tool_error", durationMs=19,
                        requestBytes=24, responseBytes=32, inputTokens=None, outputTokens=8, grantName="Equipe",
                        grantId="g", installationId="1", discovery=False, error="Erro demonstrativo", createdAt=stamps[i])
                   for i in rows[:limit]]
        return route.fulfill(json={"items": records, "nextBefore": records[-1]["createdAt"] if len(rows) > limit else None})
    route.fulfill(json=responses.get(url.path, []))


def check_dashboard(page, width):
    group = page.get_by_role("group", name="Plataformas suportadas")
    expect(page.locator("pre")).to_have_count(0)
    for button in group.get_by_role("button").all():
        button.focus()
        button.press("Enter")
        dialog = page.get_by_role("dialog", name="Conectar " + button.inner_text())
        expect(dialog.locator("pre")).to_be_visible()
        box = dialog.bounding_box()
        assert box["x"] >= 0 and box["x"] + box["width"] <= width + 1
        page.keyboard.press("Escape")
        expect(button).to_be_focused()


def check_usage(page, width):
    """Volume por conector e por ferramenta, dia a dia e busca, com todos os itens alcançáveis."""
    expect(page.get_by_role("tab", name="Consumo")).to_have_attribute("aria-selected", "true")
    day = page.get_by_role("slider", name="Inspecionar dia do gráfico")
    day.press("Home")
    expect(day).to_have_attribute("aria-valuetext", "30/11")
    day.press("End")
    expect(day).to_have_attribute("aria-valuetext", "01/12")
    page.get_by_role("button", name="Tabela", exact=True).click()
    rows = page.locator("tbody tr")
    expect(rows).to_have_count(14)
    expect(page.get_by_text("conector-6", exact=True)).to_be_attached()
    if width >= 1024:
        for column in ["Chamadas", "Com erro", "Tokens", "Média de entrada", "Média de saída", "Média total", "p95 de saída", "Tempo médio"]:
            expect(page.get_by_role("columnheader", name=column, exact=True)).to_be_visible()
        page.get_by_role("columnheader", name="Tokens", exact=True).get_by_role("button").click()
        expect(page.get_by_role("columnheader", name="Tokens", exact=True)).to_have_attribute("aria-sort", "descending")
    else:
        page.get_by_role("combobox", name="Ordenar por").click()
        page.get_by_role("option", name="Com erro").click()
        expect(page.get_by_role("columnheader", name="Com erro")).to_be_visible()
    page.get_by_role("button", name="Ferramentas", exact=True).click()
    page.get_by_role("searchbox").fill("ferramenta-13")
    expect(rows).to_have_count(1)
    expect(page.locator("tbody")).to_contain_text("ferramenta-13")


def check_calls(page, width):
    """Histórico completo, sem repetir nem pular, com a causa provável e o código para suporte no detalhe."""
    calls = page.locator("tbody tr button")
    expect(calls.first).to_have_text("call-0")
    calls.first.click()
    detail = page.get_by_role("dialog", name="call-0")
    for text in ["Erro demonstrativo", "Quase sempre é um dado que o agente enviou errado", "Equipe", "Execução"]:
        expect(detail).to_contain_text(text)
    expect(detail.get_by_role("link", name="Ver a ferramenta")).to_have_attribute("href", "/installations/1")
    expect(detail.get_by_role("button", name="Copiar código da chamada")).to_be_visible()
    page.keyboard.press("Escape")
    expect(detail).to_have_count(0)

    older = page.get_by_role("button", name="Carregar chamadas mais antigas")
    more = page.get_by_role("button", name="Mostrar mais")
    for _ in range(60):
        if older.count():
            break
        if more.count():
            more.click()
    expect(calls).to_have_count(1000)
    older.click()
    for _ in range(10):
        if calls.count() == TOTAL:
            break
        if more.count():
            more.click()
        page.wait_for_timeout(50)
    seen = [int(name.removeprefix("call-")) for name in calls.all_text_contents()]
    assert seen == list(range(TOTAL)), (len(seen), seen[:5])
    expect(older).to_have_count(0)

    # O período escolhido pelo teclado filtra o gráfico e a tabela juntos.
    start = page.get_by_role("slider", name="Início do período")
    start.focus()
    for _ in range(49):
        page.keyboard.press("ArrowRight")
    clear = page.get_by_role("button", name="Limpar o período")
    expect(clear).to_be_visible()
    assert 0 < calls.count() <= 60, calls.count()
    clear.click()
    expect(clear).to_have_count(0)


def check_redirect(page):
    """Os endereços antigos chegam na aba certa com os filtros que vinham no link."""
    log_queries.clear()
    page.goto(args.origin + "/logs?installationId=1&grantId=g&status=tool_error", wait_until="domcontentloaded")
    expect(page.locator("tbody tr").first).to_be_visible()
    asked = log_queries[-1]
    assert (asked["installationId"], asked["grantId"], asked["status"]) == (["1"], ["g"], ["tool_error"]), asked
    expect(page.get_by_role("combobox", name="Conector")).to_contain_text("Local")
    expect(page.get_by_role("combobox", name="Conexão")).to_contain_text("Equipe")
    page.get_by_role("button", name="Limpar filtros").click()
    expect(page.get_by_role("combobox", name="Conector")).to_contain_text("Todos os conectores")


with sync_playwright() as p:
    browser = p.chromium.launch(channel=args.channel)
    for width, height in [(1440, 900), (390, 844)]:
        page = browser.new_page(viewport=dict(width=width, height=height), reduced_motion="reduce")
        page.route("**/api/**", route_api)
        errors = []
        page.on("pageerror", lambda exc: errors.append(str(exc)))
        for path, check in [("/dashboard", check_dashboard), ("/usage", check_usage), ("/tokens", check_usage), ("/logs", check_calls)]:
            page.goto(args.origin + path, wait_until="domcontentloaded")
            expect(page.get_by_role("heading", level=1)).to_be_attached()
            check(page, width)
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), (width, path)
        check_redirect(page)
        assert not errors, errors
        page.close()
    browser.close()
print("PASS: six connection popovers, focus return, usage by connector and tool, full call history with details, keyboard period and old links at two sizes")
