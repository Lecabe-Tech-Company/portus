"""Browser regression for the connector catalog. Run with Python Playwright against a local web build."""
import argparse
import re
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

with sync_playwright() as playwright:
    browser = playwright.chromium.launch(channel=args.channel)
    page = browser.new_page(reduced_motion="reduce")
    page.route("**/api/**", lambda route: route.fulfill(json=responses[urlsplit(route.request.url).path]))
    page.goto(args.origin + "/installations?tab=all")
    expect(page.locator("article").first).to_be_visible()
    rail = page.get_by_role("complementary", name="Categorias do catálogo")
    for width, height in [(2287, 1379), (1920, 1080), (1547, 900), (1366, 768), (1280, 600), (1366, 540)]:
        page.set_viewport_size({"width": width, "height": height})
        expect(rail.get_by_role("searchbox", name="Buscar categoria")).to_be_visible()
        # ResizeObserver adjusts the page size after the browser computes the new grid.
        page.wait_for_function("""() => document.documentElement.scrollHeight <= innerHeight
            && document.documentElement.scrollWidth <= innerWidth
            && document.querySelector('nav[aria-label="Paginação"]').getBoundingClientRect().bottom <= innerHeight""")
    category_search = rail.get_by_role("searchbox", name="Buscar categoria")
    category_list = rail.get_by_role("list", name="Lista de categorias")
    short_page = category_list.get_by_role("button").count()
    assert 1 < short_page < len(categories)

    # Browse the full index without knowing a category name in advance.
    page.set_viewport_size({"width": 1920, "height": 1080})
    next_group = rail.get_by_role("button", name="Próximas categorias")
    # Wait for the taller viewport's category list before traversing it.
    expect(category_list.get_by_role('button').nth(short_page)).to_be_visible()
    page_range = rail.get_by_role('navigation', name='Páginas de categorias').locator('[aria-live]')
    seen = set()
    for _ in categories:
        labels = category_list.get_by_role('button').evaluate_all("buttons => buttons.map(b => b.title)")
        seen.update(labels)
        if not next_group.is_enabled():
            break
        next_group.click()
        expect(page_range).to_have_text(re.compile(rf'^{len(seen) + 1}–'))
    assert seen == set(categories), set(categories) - seen
    last = category_list.get_by_role("button", name=categories[-1])
    last.focus()
    page.keyboard.press("Enter")
    expect(page.locator("article")).to_have_count(1)
    expect(last).to_have_attribute("aria-pressed", "true")
    page.get_by_role("searchbox", name="Buscar conector").fill("sem correspondência")
    expect(page.get_by_text("Nenhum conector encontrado")).to_be_visible()
    # Other filters may set counts to zero, but never remove a category from the index.
    category_search.fill("integracao e documentacao 015")
    expect(category_list.get_by_role("button")).to_have_count(1)
    expect(category_list.get_by_role("button")).to_contain_text("015")
    category_search.fill("ausente")
    expect(rail.get_by_text("Nenhuma categoria com esse nome.")).to_be_visible()
    category_search.fill("")
    page.get_by_role("button", name="Limpar filtros").click()
    page.set_viewport_size({"width": 390, "height": 844})
    expect(rail).to_be_hidden()
    chooser = page.get_by_role("button", name="Categorias", exact=True)
    chooser.click()
    menu = page.get_by_role("dialog", name="Categorias do catálogo")
    expect(menu).to_be_visible()
    menu.get_by_role("searchbox").fill("zzzzz")
    menu.get_by_role("button", name=categories[-1], exact=False).click()
    expect(menu).to_be_hidden()
    expect(page.locator("article")).to_have_count(1)
    chosen = page.get_by_role("button", name=categories[-1], exact=True)
    expect(chosen).to_be_focused()
    chosen.click()
    expect(menu.get_by_role("button", pressed=True)).to_contain_text(categories[-1])
    page.keyboard.press("Escape")
    expect(chosen).to_be_focused()
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    page.set_viewport_size({"width": 1440, "height": 900})
    for tab_name, query, result in [
        ("Instalados (2)", "sem categoria", "Personalizado"),
        ("Minhas publicações (2)", "documentacao 015", "Conector 15"),
        ("Não instalados (137)", "documentacao 015", "Conector 15"),
    ]:
        page.get_by_role("tab", name=tab_name, exact=True).click()
        category_search.fill(query)
        category_list.get_by_role("button").first.click()
        expect(page.locator("article").first).to_contain_text(result)
    browser.close()
    print("PASS: 138 connectors, 100 categories, six desktop sizes, keyboard, empty results and mobile")
