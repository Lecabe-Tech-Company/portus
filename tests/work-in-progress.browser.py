"""O que a pessoa está fazendo não se perde: edição com busca, foco no menu do celular e erro do servidor sempre visível."""
import argparse
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

parser = argparse.ArgumentParser()
parser.add_argument("--origin", required=True)
parser.add_argument("--channel", default="chrome")
args = parser.parse_args()

NOW = "2026-01-01T00:00:00Z"


def stored(name):
    return dict(id=name, name=name, kind="secret", description="", value=None, allowedOrigins=["https://api.example.com"], usageCount=0, usedBy=[],
                createdAt=NOW, updatedAt=NOW)


CONNECTOR = dict(id="n1", slug="planilhas", name="Planilhas", logoUrl=None, customLogoUrl=None, transport="http", url="https://mcp.exemplo.com/mcp", upstreamAuth="headers",
                 status="ok", lastError=None, toolCount=0, toolsRefreshedAt=NOW, createdAt=NOW, updatedAt=NOW, tools=[], oauth=None, newerVersion=None, template=None,
                 config=dict(values={}, secretKeysSet=[], headers=[dict(name="X-API-Key", valueSet=True)]))


def api(route):
    path = urlsplit(route.request.url).path.removeprefix("/api")
    if (route.request.method, path) == ("PATCH", "/installations/n1"):
        return route.fulfill(status=400, json={"message": "Dados inválidos", "fields": {"headers.0.name": "Nome de header inválido"}})
    route.fulfill(json={
        "/auth/me": {"user": {"id": "qa", "name": "QA", "email": "qa@example.test", "role": "user", "mfaEnabled": False}},
        "/stored-values": [stored("TOKEN_BLING"), stored("CHAVE_OMIE")],
        "/installations/n1": CONNECTOR,
    }.get(path, []))


with sync_playwright() as pw:
    browser = pw.chromium.launch(channel=args.channel)
    page = browser.new_page(viewport={"width": 1440, "height": 900}, reduced_motion="reduce")
    page.route("**/api/**", api)

    # A busca muda a lista, e o valor em edição continua aberto com o que já foi digitado.
    page.goto(args.origin + "/stored-values")
    page.get_by_role("list", name="Segredos e variáveis").get_by_text("TOKEN_BLING").click()
    page.get_by_role("button", name="Editar ou trocar valor").click()
    page.get_by_label("Novo valor").fill("valor-em-edicao")
    page.get_by_role("searchbox", name="Buscar segredo ou variável").fill("omie")
    expect(page.get_by_role("list", name="Segredos e variáveis").get_by_text("TOKEN_BLING")).to_have_count(0)
    expect(page.get_by_role("heading", name="Editar TOKEN_BLING")).to_be_visible()
    expect(page.get_by_label("Novo valor")).to_have_value("valor-em-edicao")

    # O servidor recusou um header: o motivo aparece ao lado do botão.
    page.goto(args.origin + "/installations/new?installation=n1")
    page.get_by_role("button", name="Trocar", exact=True).click()
    page.get_by_label("Chave", exact=True).fill("nova-chave")
    page.get_by_role("button", name="Testar e conectar").click()
    expect(page.get_by_text("Nome de header inválido")).to_be_visible()

    # No celular a segunda barra cobre o menu: ele sai da ordem do teclado, e o foco volta a quem abriu.
    page.set_viewport_size({"width": 390, "height": 844})
    page.goto(args.origin + "/stored-values")
    page.get_by_role("button", name="Abrir menu").click()
    opener = page.locator("[data-nav-panel]:visible").first
    opener.click()
    assert opener.evaluate("(item) => Boolean(item.closest('[inert]'))")
    page.get_by_role("button", name="Voltar ao menu").click()
    expect(opener).to_be_focused()
    opener.click()
    page.keyboard.press("Escape")
    expect(opener).to_be_focused()
    browser.close()

print("PASS: edição preservada na busca, erro de header visível e foco certo no menu do celular.")
