"""Browser regression for the connector catalog. Run with Python Playwright against a local web build."""
import argparse
from urllib.parse import urlsplit
from playwright.sync_api import expect, sync_playwright

parser = argparse.ArgumentParser()
parser.add_argument("--origin", default="http://127.0.0.1:8080")
parser.add_argument("--channel", default="msedge")
args = parser.parse_args()
categories = [f"Área de integração e documentação {i:03}" for i in range(100)]
categories[-1] = "Z" * 80
catalog = [
    dict(id=str(i), name=f"Conector {i}", slug=f"conector-{i}", category=categories[i % len(categories)],
         description="Integra documentos e ferramentas.", transport="http", installCount=0, configSchema=[])
    for i in range(138)
]
responses = {
    "/api/auth/me": {"user": {"id": "local", "name": "Teste local", "role": "user", "email": "qa@example.test"}},
    "/api/catalog": catalog,
    "/api/installations": [
        dict(id="inst-a", name="Equipe", slug="equipe", template=catalog[99], status="ok", transport="http", toolCount=0),
        dict(id="inst-b", name="Personalizado", slug="personalizado", template=None, status="ok", transport="http", toolCount=0),
    ],
    "/api/templates/mine": [dict(catalog[i], status="approved", createdAt="2026-12-01") for i in (15, 99)],
}

def names(page):
    return page.locator("article h3").evaluate_all("items => items.map(item => item.textContent)")


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(channel=args.channel)
    page = browser.new_page(reduced_motion="reduce")
    page.route("**/api/**", lambda route: route.fulfill(json=responses.get(urlsplit(route.request.url).path, {})))
    page.goto(args.origin + "/installations?tab=all")
    expect(page.locator("article").first).to_be_visible()

    # The page always fits the window: only the mosaic scrolls, and no row is left with a hole.
    for width, height in [(2287, 1379), (1920, 1080), (1547, 900), (1366, 768), (1280, 600), (1366, 540)]:
        page.set_viewport_size({"width": width, "height": height})
        page.wait_for_function("""() => document.documentElement.scrollHeight <= innerHeight
            && document.documentElement.scrollWidth <= innerWidth""")
        cut = page.locator("article").evaluate_all("""items => items.filter(item => item.scrollWidth > item.clientWidth + 1
            || [...item.querySelectorAll('a, button')].some(control => control.getBoundingClientRect().right > item.getBoundingClientRect().right))
            .map(item => item.innerText)""")
        assert not cut, (width, cut)

    # Scrolling to the end brings every connector, without repeating any.
    page.set_viewport_size({"width": 1920, "height": 1080})
    mosaic = page.get_by_role("list", name="Catálogo")
    for _ in range(40):
        if page.locator("article").count() == 139:
            break
        page.locator("article").last.scroll_into_view_if_needed()
        page.mouse.move(900, 600)
        page.mouse.wheel(0, 2400)
        page.wait_for_timeout(60)
    everything = names(page)
    assert len(everything) == 139 and len(set(everything)) == 139, len(everything)
    expect(page.get_by_role("button", name="Mostrar mais")).to_have_count(0)
    # Installed first, then the catalog.
    assert set(everything[:2]) == {"Equipe", "Personalizado"}, everything[:2]
    page.wait_for_function("""() => [...document.querySelector('[aria-label="Catálogo"]').children].every(item => {
        const {a, d} = new DOMMatrixReadOnly(getComputedStyle(item).transform);
        return a === 1 && d === 1;
    })""")
    holes = mosaic.evaluate("""list => {
        const box = list.getBoundingClientRect(), gap = parseFloat(getComputedStyle(list).rowGap);
        const area = [...list.children].reduce((sum, item) => { const r = item.getBoundingClientRect(); return sum + (r.width + gap) * (r.height + gap); }, 0);
        return Math.abs(area - (box.width + gap) * (box.height + gap)) / ((box.width + gap) * (box.height + gap));
    }""")
    assert holes < 0.005, holes

    # Browse the full category index without knowing a name in advance, with the keyboard.
    category = page.get_by_role("combobox", name="Categoria")
    category.focus()
    page.keyboard.press("ArrowDown")
    options = page.get_by_role("option")
    expect(options).to_have_count(len(categories) + 2)
    listed = set(options.evaluate_all("items => items.map(item => item.textContent.replace(/ \\(\\d+\\)$/, ''))"))
    assert listed == {"Todas as categorias", "Sem categoria", *categories}, listed ^ {"Todas as categorias", "Sem categoria", *categories}
    page.get_by_placeholder("Buscar opção…").fill("zzzzz")
    expect(options).to_have_count(1)
    page.keyboard.press("Enter")
    expect(page.locator("article")).to_have_count(1)
    expect(category).to_contain_text(categories[-1])
    page.get_by_role("searchbox", name="Buscar conector").fill("sem correspondência")
    expect(page.get_by_text("Nenhum conector encontrado")).to_be_visible()

    # Search may set counts to zero, but never remove a category from the index.
    category.click()
    page.get_by_placeholder("Buscar opção…").fill("integracao e documentacao 015")
    expect(options).to_have_count(1)
    expect(options).to_contain_text("015 (0)")
    page.get_by_placeholder("Buscar opção…").fill("ausente")
    expect(page.get_by_text("Nenhuma opção encontrada.")).to_be_visible()
    page.keyboard.press("Escape")
    page.get_by_role("button", name="Limpar filtros").click()
    expect(category).to_contain_text("Todas as categorias")
    expect(page.locator("article").nth(5)).to_be_visible()

    # On a phone the chooser stays reachable and gives the focus back.
    page.set_viewport_size({"width": 390, "height": 844})
    category.click()
    page.get_by_placeholder("Buscar opção…").fill("zzzzz")
    options.first.click()
    expect(options).to_have_count(0)
    expect(page.locator("article")).to_have_count(1)
    expect(category).to_be_focused()
    category.click()
    expect(page.get_by_label("Opção atual")).to_be_visible()
    page.keyboard.press("Escape")
    expect(category).to_be_focused()
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")

    page.set_viewport_size({"width": 1440, "height": 900})
    for tab_name, query, item in [
        ("Instalados 2", "sem categoria", "Personalizado"),
        ("Minhas publicações 2", "documentacao 015", "Conector 15"),
        ("Não instalados 137", "documentacao 015", "Conector 15"),
    ]:
        page.get_by_role("tab", name=tab_name, exact=True).click()
        category.click()
        page.get_by_placeholder("Buscar opção…").fill(query)
        options.first.click()
        expect(page.get_by_role("heading", name=item, exact=True)).to_be_visible()
        expect(page.get_by_role("main").get_by_role("listitem")).to_have_count(1 if tab_name != "Não instalados 137" else 2)

    # A connector that needs access says why and leads to the fix; the most used one is the biggest.
    page.get_by_role("tab", name="Instalados 2", exact=True).click()
    responses["/api/installations"][0].update(status="needs_auth", lastError="invalid_grant", upstreamAuth="oauth")
    responses["/api/stats/usage"] = {"byMcp": [dict(mcp="personalizado", calls=80, errors=0, avgMs=10)], "topTools": [dict(mcp="personalizado", tool="buscar", calls=80, errors=0)]}
    page.reload()
    expect(page.get_by_text("Requer autenticação")).to_be_visible()
    expect(page.get_by_role("link", name="Autorizar Equipe")).to_have_attribute("href", "/installations/new?installation=inst-a")
    expect(page.get_by_text("chamadas nos últimos 7 dias")).to_be_visible()
    # Who needs a decision comes before the most used.
    assert names(page)[:2] == ["Equipe", "Personalizado"], names(page)[:2]
    browser.close()
    print("PASS: 138 connectors, 100 categories, six desktop sizes, infinite scroll, keyboard, empty results, access problems and mobile")
