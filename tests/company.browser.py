"""Página Company: o dono edita o nome (API real), quem não é dono não vê o campo, no computador e em 390 px.

Uso: python tests/company.browser.py --origin http://127.0.0.1:3000 --api http://127.0.0.1:3001 --session <cookie da sessão> [--shots pasta]
O navegador roda sem janela. O papel de membro não existe na API desta entrega, então a visão de quem não é dono
usa uma resposta de GET /api/company montada aqui, com o formato de CompanyView e todas as ações em false.
"""
import argparse
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import expect, sync_playwright

parser = argparse.ArgumentParser()
parser.add_argument("--origin", default="http://127.0.0.1:3000")
parser.add_argument("--api", default="http://127.0.0.1:3001")
parser.add_argument("--session", required=True)
parser.add_argument("--channel", default="msedge")
parser.add_argument("--shots")
args = parser.parse_args()
shots = Path(args.shots) if args.shots else None
if shots:
    shots.mkdir(parents=True, exist_ok=True)
host = urlsplit(args.origin).hostname
member_view = {
    "id": "fixture-company", "name": "Company da Bia", "role": "member", "createdAt": "2026-12-01T12:00:00.000Z",
    "can": {k: False for k in ["invite_member", "remove_member", "manage_teams", "manage_grants", "manage_resources",
                               "promote_admin", "demote_admin", "remove_admin", "transfer_ownership", "rename_company"]},
}


def proxy(route):
    url = args.api + urlsplit(route.request.url).path
    query = urlsplit(route.request.url).query
    route.fulfill(response=route.fetch(url=url + ("?" + query if query else "")))


def shot(page, name):
    if shots:
        page.add_style_tag(content="nextjs-portal{display:none!important}")  # selo do servidor de desenvolvimento cobre o rodapé
        page.screenshot(path=str(shots / name), full_page=True)


def no_overflow(page, label):
    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth"), "rolagem horizontal em " + label


with sync_playwright() as runtime:
    browser = runtime.chromium.launch(channel=args.channel)
    for label, size in [("desktop", {"width": 1366, "height": 768}), ("mobile", {"width": 390, "height": 844})]:
        context = browser.new_context(viewport=size, reduced_motion="reduce")
        context.add_cookies([{"name": "plugway_session", "value": args.session, "domain": host, "path": "/"}])
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda err: errors.append(str(err)))
        page.route("**/api/**", proxy)

        page.goto(args.origin + "/company", wait_until="networkidle")
        expect(page.get_by_role("heading", name="Company", exact=True)).to_be_visible()
        field = page.get_by_label("Nome da company")
        expect(field).to_have_value("Company de Ana Souza")
        expect(page.get_by_text("Dono", exact=True)).to_be_visible()
        if label == "desktop":
            expect(page.get_by_role("navigation", name="Navegação principal").get_by_role("link", name="Company")).to_be_visible()
        no_overflow(page, label + " dono")
        shot(page, f"company-owner-{label}.png")

        field.fill("")
        page.get_by_role("button", name="Salvar nome").click()
        expect(page.get_by_text("Informe o nome da company")).to_be_visible()
        shot(page, f"company-error-{label}.png")
        page.reload(wait_until="networkidle")
        expect(page.get_by_label("Nome da company")).to_have_value("Company de Ana Souza")

        field = page.get_by_label("Nome da company")
        field.fill("Lecabe Tech")
        page.get_by_role("button", name="Salvar nome").click()
        expect(page.get_by_text("Nome da company salvo.")).to_be_visible()
        page.reload(wait_until="networkidle")
        expect(page.get_by_label("Nome da company")).to_have_value("Lecabe Tech")
        shot(page, f"company-saved-{label}.png")
        # volta ao nome inicial para o desktop e o mobile partirem do mesmo estado
        page.get_by_label("Nome da company").fill("Company de Ana Souza")
        page.get_by_role("button", name="Salvar nome").click()
        expect(page.get_by_text("Nome da company salvo.")).to_be_visible()

        page.unroute("**/api/**")
        def member(route):
            if urlsplit(route.request.url).path == "/api/company":
                route.fulfill(json=member_view)
            else:
                proxy(route)
        page.route("**/api/**", member)
        page.goto(args.origin + "/company", wait_until="networkidle")
        expect(page.get_by_text("Company da Bia")).to_be_visible()
        expect(page.get_by_text("Só o dono altera o nome da company.")).to_be_visible()
        expect(page.get_by_label("Nome da company")).to_have_count(0)
        expect(page.get_by_role("button", name="Salvar nome")).to_have_count(0)
        no_overflow(page, label + " membro")
        shot(page, f"company-member-{label}.png")
        assert not errors, errors
        context.close()
    browser.close()
print("company.browser.py passou")
