import argparse
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

parser = argparse.ArgumentParser()
parser.add_argument("--origin", required=True)
parser.add_argument("--channel", default="chrome")
parser.add_argument("--executable")
args = parser.parse_args()

omie_preset = {
    "slug": "omie-erp", "name": "Omie ERP", "category": "ERP e Contabilidade",
    "summary": "Consulte clientes no Omie.", "authentication": "api-key",
    "docsUrl": "https://developer.omie.com.br/service-list/", "baseUrl": "https://app.omie.com.br/api/v1",
    "setup": "Configure App Key e App Secret.",
    "operations": [{"id": "clientes", "name": "Listar clientes no Omie", "path": "/geral/clientes/", "method": "POST"}],
}

nuvemshop = {
    "id": "110b0ef6-4246-414d-8dd3-112c2055bced", "slug": "nuvemshop-admin", "name": "Nuvemshop Admin",
    "description": "Gerencie o catálogo da loja.", "official": True, "visibility": "public",
    "category": "Comércio", "transport": "http", "upstreamAuth": "oauth", "configSchema": [],
}

responses = {
    "/api/auth/me": {"user": {"id": "local", "name": "QA", "email": "qa@example.test", "role": "user"}},
    "/api/catalog": [
        nuvemshop,
        {**nuvemshop, "id": "90549f11-19cd-4682-8a39-a5b650f20002", "name": "MCP Comunitário", "slug": "community", "official": False},
    ],
    "/api/rest-endpoints/import/official": [omie_preset],
    "/api/catalog/" + nuvemshop["id"]: nuvemshop,
}

with sync_playwright() as playwright:
    browser = playwright.chromium.launch(**(
        {"executable_path": args.executable} if args.executable else {"channel": args.channel}
    ))
    page = browser.new_page(viewport={"width": 390, "height": 844}, reduced_motion="reduce")
    page.route("**/api/**", lambda route: route.fulfill(json=responses.get(urlsplit(route.request.url).path, [])))
    page.goto(args.origin + "/catalog")
    expect(page.get_by_role("heading", name="Marketplace")).to_be_visible()

    connect = page.get_by_role("link", name="Conectar: Nuvemshop Admin")
    expect(connect).to_have_attribute("href", "/installations/new?template=" + nuvemshop["id"])
    mcp = page.get_by_role("listitem").filter(has=connect)
    expect(mcp.get_by_text("MCP", exact=True)).to_be_visible()
    expect(mcp.get_by_text("Oficial do Plugway")).to_be_visible()

    page.get_by_role("combobox", name="Origem").click()
    page.get_by_role("option", name="Comunidade").click()
    expect(page.get_by_role("heading", name="MCP Comunitário")).to_be_visible()
    expect(connect).to_have_count(0)
    page.get_by_role("button", name="APIs REST").click()
    search = page.get_by_role("searchbox", name="Buscar integração")
    search.fill("/geral/clientes/")
    omie = page.get_by_role("link", name="Ver endpoints: Omie ERP")
    expect(omie).to_be_visible()
    expect(page.get_by_role("listitem").filter(has=omie).get_by_text("API REST", exact=True)).to_be_visible()
    page.reload()
    expect(search).to_have_value("/geral/clientes/")
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")

    omie.click()
    expect(page.get_by_role("heading", name="Omie ERP", level=1)).to_be_visible()
    expect(page.get_by_text("/geral/clientes/", exact=True)).to_be_visible()
    expect(page.get_by_role("link", name="Importar API")).to_have_attribute("href", "/endpoints/import?preset=omie-erp")
    page.get_by_role("link", name="Marketplace", exact=True).last.click()
    page.get_by_role("button", name="Importar integração").click()
    dialog = page.get_by_role("dialog", name="Importar integração")
    expect(dialog.get_by_role("link", name="Conectar MCP por URL")).to_have_attribute("href", "/installations/remote")
    expect(dialog.get_by_role("link", name="Importar OpenAPI, Swagger ou Postman")).to_have_attribute("href", "/endpoints/import")
    page.keyboard.press("Escape")
    page.set_viewport_size({"width": 1440, "height": 900})
    expect(page.get_by_role("heading", name="Marketplace")).to_be_visible()
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    browser.close()

print("PASS: Marketplace MCP e REST, origem, busca por rota, detalhes, importação e layout responsivo.")
