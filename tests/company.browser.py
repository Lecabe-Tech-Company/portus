"""Página Company: o dono edita o nome, quem não é dono não vê o campo, no computador e em 390 px.

Uso sem sessão (o que o Baseline roda): python tests/company.browser.py --origin http://127.0.0.1:3000 --channel chrome
  Toda a API é simulada aqui (GET e PATCH /api/company e /api/auth/me), no formato real das respostas.
Uso com a API real: ... --api http://127.0.0.1:3001 --session <cookie da sessão> [--shots pasta]
  O dono usa a API real. A visão de quem não é dono sempre é simulada: o papel de membro não existe na API desta entrega.
Capturas (--shots pasta, com a API real do dono; cada nome vale para desktop e mobile):
  settings-data-<desktop|mobile>.png        Configurações, "Dados e conta"; --settings-only tira só esta, também na versão sem a página Company
  company-owner-<...>.png                   Company do dono
  company-error-<...>.png                   erro local do campo (nome vazio)
  company-server-error-<...>.png            recusa do servidor ("Nome recusado"), simulada, só sem --session
  company-saved-<...>.png                   nome salvo
  company-member-<...>.png                  visão de membro, simulada, com nome longo
O navegador roda sem janela.
"""
import argparse
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import expect, sync_playwright

parser = argparse.ArgumentParser()
parser.add_argument("--origin", default="http://127.0.0.1:3000")
parser.add_argument("--api", default="http://127.0.0.1:3001")
parser.add_argument("--session")
parser.add_argument("--channel", default="msedge")
parser.add_argument("--shots")
parser.add_argument("--settings-only", action="store_true")
args = parser.parse_args()
if args.settings_only and not (args.session and args.shots):
    parser.error("--settings-only precisa de --session e --shots")
real = bool(args.session)
if real and any(urlsplit(u).hostname not in ("127.0.0.1", "localhost") for u in (args.origin, args.api)):
    parser.error("com --session o cookie só vai para a tela e a API locais (127.0.0.1 ou localhost)")
shots = Path(args.shots) if args.shots else None
if shots:
    shots.mkdir(parents=True, exist_ok=True)
host = urlsplit(args.origin).hostname
INITIAL = "Company de Ana Souza"
CAN_KEYS = ["invite_member", "remove_member", "manage_teams", "manage_grants", "manage_resources",
            "promote_admin", "demote_admin", "remove_admin", "transfer_ownership", "rename_company"]
LONG_NAME = "W" * 80
member_view = {
    "id": "fixture-company", "name": LONG_NAME, "role": "member", "createdAt": "2026-12-01T12:00:00.000Z",
    "can": {k: False for k in CAN_KEYS},
}
user = {"id": "fixture", "name": "Ana Souza", "email": "ana@example.test", "role": "user", "mfaEnabled": False}


class FakeCompany:
    """A API simulada do dono: guarda o nome e devolve as mesmas formas de resposta da API."""

    def __init__(self):
        self.name = INITIAL
        self.held = None  # PATCH que o teste segura para mexer no campo enquanto o salvamento está em andamento
        self.hold_next = False

    def view(self):
        return {"id": "fixture-company", "name": self.name, "role": "owner", "createdAt": "2026-12-01T12:00:00.000Z",
                "can": {k: True for k in CAN_KEYS}}

    def handle(self, route):
        path = urlsplit(route.request.url).path
        if path == "/api/auth/me":
            return route.fulfill(json={"user": user})
        if path != "/api/company":
            return route.fulfill(status=503, json={"message": "Serviço temporariamente indisponível."})
        if route.request.method == "GET":
            return route.fulfill(json=self.view())
        sent = route.request.post_data_json["name"]
        if sent == "Falha geral":
            return route.fulfill(status=503, json={"message": "Serviço temporariamente indisponível."})
        if sent == "Nome recusado":
            return route.fulfill(status=400, json={"message": "Dados inválidos", "fields": {"name": "Nome recusado pelo servidor"}})
        if self.hold_next:
            self.hold_next = False
            self.held = (route, sent)
            return None
        self.name = sent
        return route.fulfill(json=self.view())

    def release(self):
        route, sent = self.held
        self.held = None
        self.name = sent
        route.fulfill(json=self.view())


def proxy(route):
    url = args.api + urlsplit(route.request.url).path
    query = urlsplit(route.request.url).query
    # sem redirecionamento: um 3xx levaria a sessão para fora da API local
    response = route.fetch(url=url + ("?" + query if query else ""), max_redirects=0)
    assert not 300 <= response.status < 400, "a API local respondeu com redirecionamento: " + str(response.status)
    route.fulfill(response=response)


def only_local(route):
    if urlsplit(route.request.url).hostname in ("127.0.0.1", "localhost"):
        route.fallback()
    else:
        route.abort()


def time_step(ms):
    page_ref[0].wait_for_timeout(ms)  # só a espera do Playwright deixa as rotas simuladas rodarem


page_ref = [None]


def shot(page, name):
    if shots:
        page.add_style_tag(content="nextjs-portal{display:none!important}")  # selo do servidor de desenvolvimento cobre o rodapé
        page.screenshot(path=str(shots / name), full_page=True)


def settings_shot(page, label):
    page.goto(args.origin + "/settings", wait_until="networkidle")
    heading = page.get_by_role("heading", name="Dados e conta", exact=True)
    expect(heading).to_be_visible()
    heading.scroll_into_view_if_needed()
    no_overflow(page, "Dados e conta " + label)
    shot(page, f"settings-data-{label}.png")


def no_overflow(page, label):
    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth"), "rolagem horizontal em " + label


def wait_until(condition, what):
    for _ in range(200):
        if condition():
            return
        time_step(50)
    raise AssertionError("não aconteceu: " + what)


def field_error_is_announced(page, message, alert):
    field = page.get_by_label("Nome da company")
    expect(page.get_by_text(message)).to_have_count(1)  # só no campo, sem repetir em aviso
    # um só anúncio: alerta quando o foco já estava no campo (Enter); vindo do botão, o foco volta e lê a descrição
    expect(page.get_by_role("alert").filter(has_text=message)).to_have_count(1 if alert else 0)
    expect(field).to_be_focused()
    expect(field).to_have_attribute("aria-invalid", "true")
    described = field.get_attribute("aria-describedby").split()
    assert any(page.locator("#" + i).inner_text() == message for i in described), "o erro não está ligado ao campo"


with sync_playwright() as runtime:
    browser = runtime.chromium.launch(channel=args.channel)
    for label, size in [("desktop", {"width": 1366, "height": 768}), ("mobile", {"width": 390, "height": 844})]:
        context = browser.new_context(viewport=size, reduced_motion="reduce")
        if real:
            context.add_cookies([{"name": "plugway_session", "value": args.session, "domain": host, "path": "/"}])
            context.route("**/*", only_local)  # com a sessão, nada sai da máquina
        page = context.new_page()
        page_ref[0] = page
        errors = []
        page.on("pageerror", lambda err: errors.append(str(err)))
        fake = FakeCompany()
        page.route("**/api/**", proxy if real else fake.handle)

        if real and shots:
            settings_shot(page, label)
        if args.settings_only:
            assert not errors, errors
            context.close()
            continue

        page.goto(args.origin + "/company", wait_until="networkidle")
        expect(page.get_by_role("heading", name="Company", exact=True)).to_be_visible()
        field = page.get_by_label("Nome da company")
        expect(field).to_have_value(INITIAL)
        expect(page.get_by_text("Dono", exact=True)).to_be_visible()
        if label == "desktop":
            expect(page.get_by_role("navigation", name="Navegação principal").get_by_role("link", name="Company")).to_be_visible()
        no_overflow(page, label + " dono")
        shot(page, f"company-owner-{label}.png")

        # o limite é conferido no envio, em caracteres, e não por maxLength
        field.fill("😀" * 81)
        page.get_by_role("button", name="Salvar nome").click()
        field_error_is_announced(page, "Use até 80 caracteres", alert=False)
        # o erro pertence ao texto que o gerou: voltar ao nome salvo o apaga
        field.fill(INITIAL)
        expect(field).not_to_have_attribute("aria-invalid", "true")
        expect(page.get_by_text("Use até 80 caracteres")).to_have_count(0)
        field.fill("😀" * 81)
        field.press("Enter")
        field_error_is_announced(page, "Use até 80 caracteres", alert=True)

        field.fill("")
        page.get_by_role("button", name="Salvar nome").click()
        field_error_is_announced(page, "Informe o nome da company", alert=False)
        shot(page, f"company-error-{label}.png")
        page.reload(wait_until="networkidle")
        expect(page.get_by_label("Nome da company")).to_have_value(INITIAL)

        if not real:
            field = page.get_by_label("Nome da company")
            field.fill("Nome recusado")
            page.get_by_role("button", name="Salvar nome").click()
            expect(page.get_by_label("Nome da company")).to_have_attribute("aria-invalid", "true")
            # o aviso, se houvesse, aparece no mesmo instante do erro e some em menos de um segundo: olhar logo
            assert "Dados inválidos" not in page.locator("body").inner_text(), "erro de campo virou aviso geral"
            field_error_is_announced(page, "Nome recusado pelo servidor", alert=False)
            shot(page, f"company-server-error-{label}.png")
            field.fill("Nome recusado de outro jeito")
            expect(field).not_to_have_attribute("aria-invalid", "true")
            page.reload(wait_until="networkidle")
            field.fill("Falha geral")
            page.get_by_role("button", name="Salvar nome").click()
            expect(page.get_by_text("Serviço temporariamente indisponível.")).to_be_visible()  # falha geral usa o aviso
            expect(page.get_by_label("Nome da company")).not_to_have_attribute("aria-invalid", "true")
            page.reload(wait_until="networkidle")

        field = page.get_by_label("Nome da company")
        field.fill("Lecabe Tech")
        page.get_by_role("button", name="Salvar nome").click()
        expect(page.get_by_text("Nome da company salvo.")).to_be_visible()
        page.reload(wait_until="networkidle")
        expect(page.get_by_label("Nome da company")).to_have_value("Lecabe Tech")
        shot(page, f"company-saved-{label}.png")

        if not real:
            # o que a pessoa digita enquanto o salvamento está em andamento não é apagado pela resposta
            field = page.get_by_label("Nome da company")
            submit = page.locator("form button[type=submit]")  # enquanto salva o botão perde o nome acessível
            field.fill("Primeiro nome")
            fake.hold_next = True
            submit.click()
            wait_until(lambda: fake.held is not None, "o primeiro PATCH chegar à API simulada")
            expect(submit).to_be_disabled()
            field.fill("Segundo nome digitado durante o salvamento")
            fake.release()
            expect(page.get_by_text("Nome da company salvo.")).to_be_visible()
            expect(field).to_have_value("Segundo nome digitado durante o salvamento")
            expect(submit).to_be_enabled()
            submit.click()
            wait_until(lambda: fake.name == "Segundo nome digitado durante o salvamento", "o segundo PATCH ser aceito")
            # só o botão com nome de novo mostra que a tela terminou o segundo salvamento; recarregar antes cortaria a resposta
            expect(page.get_by_role("button", name="Salvar nome")).to_be_disabled()
            page.reload(wait_until="networkidle")
            expect(page.get_by_label("Nome da company")).to_have_value("Segundo nome digitado durante o salvamento")

        # volta ao nome inicial para o desktop e o mobile partirem do mesmo estado
        page.get_by_label("Nome da company").fill(INITIAL)
        page.get_by_role("button", name="Salvar nome").click()
        expect(page.get_by_text("Nome da company salvo.").first).to_be_visible()

        # Visão de quem não é dono: sempre simulada, em qualquer modo.
        page.unroute("**/api/**")

        def member(route):
            if urlsplit(route.request.url).path == "/api/company":
                route.fulfill(json=member_view)
            elif real:
                proxy(route)
            else:
                fake.handle(route)

        page.route("**/api/**", member)
        page.goto(args.origin + "/company", wait_until="networkidle")
        name = page.get_by_text(LONG_NAME)
        expect(name).to_be_visible()
        expect(page.get_by_text("Só o dono altera o nome da company.")).to_be_visible()
        expect(page.get_by_label("Nome da company")).to_have_count(0)
        expect(page.get_by_role("button", name="Salvar nome")).to_have_count(0)
        no_overflow(page, label + " membro")
        box = name.bounding_box()
        panel = page.locator("dl").bounding_box()
        assert box["x"] + box["width"] <= panel["x"] + panel["width"] + 1, "o nome da company ultrapassa o painel em " + label
        assert name.evaluate("el => el.scrollWidth <= el.clientWidth + 1"), "o nome da company é cortado em " + label
        shot(page, f"company-member-{label}.png")
        assert not errors, errors
        context.close()
    browser.close()
print("company.browser.py passou (" + ("só Configurações, Dados e conta" if args.settings_only else "API real do dono; membro simulado" if real else "API simulada; membro simulado") + ")")
