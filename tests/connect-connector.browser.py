"""Connect, reconnect and share a connector against a mocked API: request bodies, focus, OAuth return and access scopes."""
import argparse
from urllib.parse import urlsplit
from playwright.sync_api import expect, sync_playwright

parser = argparse.ArgumentParser()
parser.add_argument("--origin", default="http://127.0.0.1:3000")
parser.add_argument("--channel", default="msedge")
args = parser.parse_args()

URL = "https://mcp.exemplo.com/mcp"
NOW = "2026-01-01T00:00:00Z"
tools = [dict(name="get_x", description="Lê x"), dict(name="set_x", description="Muda x")]
state = {"registration": "dcr", "status": "ok"}
sent = []


def installation():
    return dict(id="n1", slug="exemplo", name="Exemplo", logoUrl=None, customLogoUrl=None, transport="http", url=URL, upstreamAuth="none",
                status=state["status"], lastError=None if state["status"] == "ok" else "UPSTREAM_UNAUTHORIZED: Credencial recusada.",
                template=None, toolCount=2, toolsRefreshedAt=NOW, createdAt=NOW, updatedAt=NOW, tools=tools, oauth=None, newerVersion=None,
                config=dict(values={}, secretKeysSet=[], headers=[]))


def scope(installation_id, allowed):
    return dict(id=installation_id, slug=installation_id, name=installation_id, transport="http", status="ok", allowedTools=allowed)


grant = dict(id="g1", type="token", name="Agente", skillIds=[], tokenPrefix="plw", clientName=None, lastUsedAt=None, expiresAt=None,
             revokedAt=None, createdAt=NOW, installations=[scope("outro", ["a"])])
usage = dict(totals=dict(calls=10, errors=1, p95Ms=900, totalTokens=2000), byGrant=[dict(grantId="g1", calls=10)])
by_tool = [dict(tool="get_x", discovery=False, calls=10, errors=1)]


def registration():
    manual = state["registration"] == "manual"
    guide = dict(id="g", name="Google", consoleUrl="https://console.example.test", steps=["Crie o app"], requiresSecret=True)
    return dict(mode=state["registration"], issuer=None, authorizationServerUrl=None, scopesSupported=[], guide=guide if manual else None,
                hasClient=False, needsClient=manual, callbackUrl="https://plugway.example.test/callback")


def api(route):
    request = route.request
    path = urlsplit(request.url).path.removeprefix("/api")
    body = request.post_data_json if request.post_data else None
    if request.method != "GET":
        sent.append((request.method, path, body))
    if path == "/grants/g1":
        grant["installations"] = [scope(item["installationId"], item["allowedTools"]) for item in body["installations"]]
    if (request.method, path) == ("POST", "/installations"):
        return route.fulfill(status=201, json={"id": "n1"})
    responses = {
        "/auth/me": {"user": {"id": "qa", "name": "QA", "email": "qa@example.test", "role": "user", "mfaEnabled": False}},
        "/installations/oauth/probe": registration(),
        "/installations/n1/oauth/start": {"authorizationUrl": args.origin + "/healthz?login=1"},
        "/installations/n1": installation(),
        "/grants": [grant],
        "/grants/g1": grant,
        "/stats/usage": usage,
        "/stats/tokens": {"byTool": by_tool},
        "/logs": {"items": [], "nextBefore": None},
    }
    route.fulfill(json=responses.get(path, []))


with sync_playwright() as pw:
    browser = pw.chromium.launch(channel=args.channel)
    page = browser.new_page(viewport={"width": 1440, "height": 768}, reduced_motion="reduce")
    errors = []
    page.on("pageerror", lambda err: errors.append(str(err)))
    page.route("**/api/**", api)
    chosen = page.get_by_role("radio", checked=True)

    def open_by_url(name=None):
        page.goto(args.origin + "/installations/remote")
        page.get_by_label("URL do servidor MCP").fill(URL)
        if name:
            page.get_by_label("Nome", exact=True).fill(name)

    # Verificar sugere o nome e a forma de conectar.
    open_by_url()
    page.get_by_role("button", name="Verificar").click()
    expect(page.get_by_label("Nome", exact=True)).to_have_value("Exemplo")
    expect(chosen).to_contain_text("Recomendado")

    # Setas trocam a forma; "Bearer" colado junto não vira prefixo duplo; o segredo não aparece na tela.
    chosen.focus()
    page.keyboard.press("ArrowDown")
    page.keyboard.press("ArrowDown")
    expect(chosen).to_contain_text("Token Bearer")
    token = page.get_by_label("Token", exact=True)
    expect(token).to_have_attribute("type", "password")
    token.fill("Bearer abc")
    sent.clear()
    page.keyboard.press("Enter")
    expect(page.get_by_text("Exemplo conectado")).to_be_visible()
    assert sent[0][2]["headers"] == [{"name": "Authorization", "value": "Bearer abc"}], sent

    # Liberar o conector novo não mexe no que a conexão já podia usar em outro.
    page.get_by_role("switch", name="Agente pode usar Exemplo").click()
    expect(page.get_by_role("switch", name="Agente pode usar Exemplo")).to_be_checked()
    other = {"installationId": "outro", "allowedTools": ["a"], "allowedEndpoints": None}
    assert sent[-1][2]["installations"] == [other, {"installationId": "n1", "allowedTools": None, "allowedEndpoints": None}], sent[-1]

    # Na página do conector, desligar uma ferramenta lista as outras e mantém o escopo alheio.
    page.goto(args.origin + "/installations/n1")
    page.get_by_role("switch", name="Agente pode usar get_x").click()
    expect(page.get_by_role("switch", name="Agente pode usar get_x")).not_to_be_checked()
    assert sent[-1][2]["installations"] == [other, {"installationId": "n1", "allowedTools": ["set_x"], "allowedEndpoints": None}], sent[-1]
    assert page.evaluate("document.querySelector('main').scrollHeight <= document.querySelector('main').clientHeight")

    # Provedor sem cadastro automático: nada é criado antes de pedir o app, e o foco vai para o campo que falta.
    state["registration"] = "manual"
    open_by_url("Exemplo")
    sent.clear()
    page.get_by_role("button", name="Entrar com o provedor").click()
    expect(chosen).to_contain_text("Login com o seu app OAuth")
    assert [path for _, path, _ in sent] == ["/installations/oauth/probe"], sent
    page.get_by_role("button", name="Salvar e entrar").click()
    expect(page.get_by_label("Client ID")).to_be_focused()
    expect(page.get_by_text("O Google exige o Client Secret.")).to_be_visible()
    page.get_by_label("Client ID").fill("cid")
    page.get_by_label("Client Secret").fill("segredo")
    page.get_by_role("button", name="Salvar e entrar").click()
    page.wait_for_url("**/healthz?login=1")
    assert sent[-2][2]["oauthClient"] == {"clientId": "cid", "clientSecret": "segredo"}, sent

    # Desistir do login volta para a reconexão deste conector, e não para um formulário que criaria outro.
    page.go_back()
    page.wait_for_url("**/installations/new?installation=n1")
    expect(page.get_by_text("Reconectar Exemplo").last).to_be_visible()

    # Criado mas recusado: a reconexão abre com o motivo.
    state.update(status="error", registration="dcr")
    open_by_url("Exemplo")
    page.get_by_role("radio", name="Sem autenticação").click()
    page.get_by_role("button", name="Testar e conectar").click()
    page.wait_for_url("**/installations/new?installation=n1")
    expect(page.get_by_role("region", name="Conector").get_by_text("recusou a conexão sem credencial")).to_be_visible()

    for route in ("/installations/remote", "/installations/n1", "/installations/new?installation=n1"):
        page.set_viewport_size({"width": 320, "height": 640})
        page.goto(args.origin + route, wait_until="networkidle")
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), route
    assert not errors, errors
    browser.close()
    print("PASS verify, methods by keyboard, token body, access scopes, own OAuth app, provider return, failure reason and 320 px")
