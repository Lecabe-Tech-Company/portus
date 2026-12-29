"""Overview: first steps, alerts, indicators, chart, ranking, search, filters and agent buttons."""
import argparse
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import expect, sync_playwright

parser = argparse.ArgumentParser()
parser.add_argument("--origin", default="http://127.0.0.1:8080")
parser.add_argument("--channel", default="msedge")
args = parser.parse_args()

DAYS = [f"2026-12-{day:02}" for day in range(1, 9)]
AGENTS = ["Claude", "Claude Code", "Codex", "Cursor", "VS Code", "Kiro", "Trae", "OpenCode", "Outro"]
connector = lambda id, name, **extra: dict(
    dict(id=id, slug=name.lower(), name=name, status="ok", transport="http", upstreamAuth="oauth", url=None, logoUrl=None, template=None, lastError=None,
         toolCount=1, tools=[dict(name=f"{name.lower()}_buscar", description="")]), **extra)
installations = [connector("a", "Agenda", status="needs_auth"), connector("b", "Notas"), connector("c", "Quadros")]
template = dict(id="t", slug="planilhas", name="Planilhas", category="Dados", description="", transport="http", upstreamAuth="none", configSchema=[],
                official=True, visibility="public", installCount=3, logoUrl=None, packageRef=None, url=None)
grant = dict(id="g1", type="oauth", name="Cursor do trabalho", clientName="Cursor", lastUsedAt="2099-01-01T00:00:00Z", createdAt="2099-01-01T00:00:00Z",
             expiresAt=None, revokedAt=None, skillIds=[], installations=[dict(id="b", slug="notas", name="Notas", status="ok")])
old = dict(grant, id="g2", name="Notebook antigo", clientName="Outro app", lastUsedAt="2026-01-01T00:00:00Z")


def usage(query):
    hours = [dict(hour=f"2026-12-08T{hour:02}:00:00.000Z", calls=2, errors=0, tokens=20) for hour in range(24)]
    before = "T" in query.get("from", [""])[0]
    calls = 50 if before else 100
    return dict(
        days=int(query.get("days", ["7"])[0]), **{"from": DAYS[0], "to": DAYS[-1]},
        totals=dict(calls=calls, errors=2, errorRate=.02, p50Ms=100, p95Ms=800, totalTokens=4000, accountTotalTokens="4000"),
        # The window starts in the middle of a day, so the first of the eight days is partial.
        byDay=[dict(day=day, calls=10 + i, errors=i % 2, tokens=100 * i) for i, day in enumerate(DAYS)],
        **({"byHour": hours} if query.get("days") == ["1"] else {}),
        byGrant=[dict(grantId="g1", grantName="Cursor do trabalho", calls=60, errors=0, tokens=1000, share=.6), dict(grantId=None, grantName="Sem credencial", calls=30, errors=0, tokens=500, share=.3)],
        byMcp=[dict(mcp="notas", calls=60, errors=1, avgMs=10), dict(mcp="quadros", calls=40, errors=10, avgMs=10)],
        topTools=[dict(mcp="notas", tool="notas_buscar", calls=60, errors=0, tokens=100)],
        heaviestTools=[dict(mcp="quadros", tool="quadros_buscar", calls=1, errors=0, tokens=3000)],
        installations={}, activeGrants=1)


asked = []


def serve(page, installed, grants):
    responses = {
        "/api/auth/me": {"user": {"id": "qa", "role": "user", "name": "QA", "mfaEnabled": True}},
        "/api/installations": installed, "/api/grants": grants, "/api/catalog": [template],
    }

    def handle(route):
        url = urlsplit(route.request.url)
        query = parse_qs(url.query)
        if url.path == "/api/stats/usage":
            asked.append(query)
            return route.fulfill(json=usage(query))
        route.fulfill(json=responses.get(url.path, []))

    page.unroute("**/api/**")
    page.route("**/api/**", handle)
    page.goto(args.origin + "/dashboard", wait_until="domcontentloaded")


def check_first_steps(page):
    """A new account sees the next step, never empty numbers."""
    serve(page, [], [])
    expect(page.get_by_role("heading", name="Três passos até a primeira chamada")).to_be_visible()
    expect(page.locator("[aria-current=step]")).to_contain_text("Conecte um sistema")
    expect(page.get_by_role("link", name="Planilhas")).to_have_attribute("href", "/installations/new?template=t")
    expect(page.get_by_text("Consumo", exact=True)).to_have_count(0)
    serve(page, installations[1:], [])
    expect(page.locator("[aria-current=step]")).to_contain_text("Ligue o seu agente")
    expect(page.get_by_text("Quadros conectado")).to_be_visible()
    serve(page, installations[1:], [dict(grant, lastUsedAt=None)])
    expect(page.locator("[aria-current=step]")).to_contain_text("Faça a primeira chamada")


def check_agents(page, width):
    group = page.get_by_role("group", name="Agentes")
    buttons = group.get_by_role("button").all()
    assert [button.inner_text().strip() for button in buttons] == AGENTS
    expect(group.get_by_role("img", name="já conectado")).to_have_count(1)
    for button, name in zip(buttons, AGENTS):
        button.focus()
        button.press("Enter")
        dialog = page.get_by_role("dialog", name=f"Conectar {name}", exact=True)
        expect(dialog.get_by_role("button", name="Copiar").first).to_be_visible()
        expect(dialog).to_contain_text("/mcp")
        box = dialog.bounding_box()
        assert box["x"] >= 0 and box["x"] + box["width"] <= width + 1, (name, box)
        page.keyboard.press("Escape")
        expect(button).to_be_focused()


def check_overview(page, width):
    serve(page, installations, [grant, old])
    strip = page.get_by_role("region", name="Alerta mais grave")
    expect(strip).to_contain_text("Agenda precisa de autorização")
    expect(strip.get_by_role("link", name="Autorizar")).to_have_attribute("href", "/installations/new?installation=a")
    # Connected but failing often is unstable too, and an idle connection asks for a decision.
    strip.get_by_role("button", name="Ver mais 2 alertas").click()
    dialog = page.get_by_role("dialog", name="Outros alertas")
    expect(dialog).to_contain_text("Quadros está instável")
    expect(dialog).to_contain_text("10 de 40 chamadas falharam")
    dialog.get_by_role("button", name="Ocultar: Notebook antigo").click()
    expect(dialog.get_by_role("listitem")).to_have_count(1)
    page.keyboard.press("Escape")
    expect(strip.get_by_role("button", name="Ver mais 1 alerta")).to_be_visible()

    numbers = page.get_by_label("Indicadores do período")
    for text in ["100% mais que na semana anterior", "Atenção", "98%", "2 com erro, meta de 99%", "800 ms", "Bom", "4 mil"]:
        expect(numbers).to_contain_text(text)

    chart = page.get_by_role("group", name="Gráfico de consumo")
    chart.focus()
    page.keyboard.press("Home")
    expect(page.get_by_text("02/12: 11 chamadas, 1 com erro")).to_be_visible()
    page.keyboard.press("End")
    expect(page.get_by_text("08/12: 17 chamadas, 1 com erro")).to_be_visible()

    ranking = page.get_by_role("region", name="Quem mais consome")
    expect(ranking.get_by_role("link", name="Cursor do trabalho")).to_have_attribute("href", "/credentials/g1")
    expect(ranking).to_contain_text("Sem conexão")
    expect(ranking).to_contain_text("Outras conexões")
    page.get_by_role("button", name="Tokens", exact=True).click()
    ranking.get_by_role("button", name="Ferramenta").click()
    expect(ranking).to_contain_text("quadros.quadros_buscar")
    expect(ranking).to_contain_text("75%")

    page.get_by_role("button", name="24 h").click()
    expect(page.get_by_text("4 mil tokens nas últimas 24 horas")).to_be_visible()
    page.get_by_role("button", name="Filtros").click()
    page.get_by_role("combobox", name="Conector", exact=True).click()
    page.get_by_role("option", name="Notas").click()
    expect(page.get_by_role("button", name="Filtros, 1 em uso")).to_be_attached()
    assert asked[-1]["installationId"] == ["b"], asked[-1]
    page.get_by_role("button", name="Limpar filtros").click()
    page.keyboard.press("Escape")
    check_agents(page, width)


def check_search(page):
    """Search reaches tools and the catalog, and remembers where the person went."""
    page.keyboard.press("/")
    search = page.get_by_role("combobox", name="Buscar conector ou ferramenta")
    expect(search).to_be_focused()
    search.fill("notas buscar")
    expect(page.get_by_role("option")).to_have_count(1)
    search.fill("nada parecido")
    expect(page.get_by_text("Nada encontrado.")).to_be_visible()
    search.fill("planilhas")
    expect(page.get_by_role("option")).to_contain_text("Não instalado")
    search.fill("notas_buscar")
    page.keyboard.press("Enter")
    page.wait_for_url("**/installations/b?q=notas_buscar")
    page.goto(args.origin + "/dashboard")
    search.click()
    expect(page.get_by_text("Buscas recentes")).to_be_visible()
    expect(page.get_by_role("option")).to_contain_text("notas.notas_buscar")
    page.keyboard.press("Escape")
    expect(page.get_by_role("option")).to_have_count(0)


with sync_playwright() as p:
    browser = p.chromium.launch(channel=args.channel)
    for width, height in [(1440, 900), (390, 844)]:
        page = browser.new_context(viewport=dict(width=width, height=height), reduced_motion="reduce", locale="pt-BR").new_page()
        errors = []
        page.on("pageerror", lambda exc: errors.append(str(exc)))
        check_first_steps(page)
        check_overview(page, width)
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), width
        if width == 1440:
            assert page.evaluate("document.documentElement.scrollHeight <= innerHeight"), "the page must fit the window"
        check_search(page)
        assert not errors, errors
        page.close()
    browser.close()
print("PASS: first steps, alerts, indicators, chart by keyboard, ranking, filters, nine agents and search at two sizes")
