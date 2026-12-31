"""APIs como rua de instâncias: agrupamento, uso, ativação em lote, exclusão por instância e importação em etapas."""
import argparse
import json
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

parser = argparse.ArgumentParser()
parser.add_argument("--origin", required=True)
parser.add_argument("--channel", default="chrome")
args = parser.parse_args()

DEFINITION = {"id": "def-omie", "name": "Omie", "slug": "omie", "description": "", "baseUrl": "https://api.example.com/v1",
              "docsUrl": None, "sourceFormat": "openapi3", "instanceCount": 3}
LABELS = ["Loja Centro", "Loja Norte", "Loja Online"]
OPERATIONS = [("Listar clientes", "POST", "/clientes"), ("Incluir cliente", "POST", "/clientes"), ("Buscar produto", "GET", "/produtos/{id}")]


def service(index, label):
    return {"id": f"svc-{index}", "slug": f"loja-{index}", "name": f"Omie, {label}", "description": "", "baseUrl": "https://api.example.com/v1",
            "docsUrl": None, "sourceFormat": "openapi3", "definitionId": "def-omie", "endpointCount": 3, "activeEndpointCount": 2,
            "auth": {"type": "none", "status": "idle", "headerName": "Authorization", "tokenPrefix": "Bearer ", "hasToken": False}}


def endpoint(service_index, index, enabled=True):
    name, method, path = OPERATIONS[index]
    return {"id": f"ep-{service_index}-{index}", "slug": f"loja-{service_index}-{index}", "name": name, "description": "", "serviceId": f"svc-{service_index}",
            "method": method, "url": "https://api.example.com/v1" + path, "urlParamsCount": 0, "headerCount": 0, "enabled": enabled, "responsePolicy": "metadata_only", "timeoutMs": 30000}


state = {
    "services": [service(i, label) for i, label in enumerate(LABELS)],
    "endpoints": [endpoint(s, i, enabled=i != 1) for s in range(3) for i in range(3)],
}
calls = []
OFFICIAL = {"slug": "bling", "name": "Bling ERP", "category": "ERP", "summary": "Produtos e pedidos.", "authentication": "bearer-token",
            "docsUrl": "https://docs.example.com/", "setup": "Use o token.", "operations": [{"id": "a", "name": "Listar produtos", "path": "/produtos", "method": "GET"}]}
PREVIEW = {
    "detectedFormat": "openapi3", "detectedFramework": "Catálogo", "specUrl": None, "servers": ["https://api.bling.example/v3"], "warnings": [],
    "serviceSuggestion": {"name": "Bling ERP", "slug": "bling", "description": "Use o token.", "baseUrl": "https://api.bling.example/v3", "docsUrl": "https://docs.example.com/", "sourceFormat": "official-rest"},
    "authSchemes": [{"key": "vendor", "scheme": "bearer", "headerName": "Authorization", "prefix": "Bearer ", "label": "Bearer"}],
    "summary": {"total": 3, "compatible": 2, "incompatible": 1, "truncated": False}, "matchedService": None, "maxCommitOperations": None,
    "operations": [
        {"key": k, "slug": slug, "name": name, "description": "", "method": method, "path": path, "tags": [], "urlParams": [], "suggestedHeaders": [], "inputSchema": None,
         "outputSchema": None, "compatible": ok, "warnings": [], "slugConflict": False, **({} if ok else {"incompatibleReason": "Usa envio de arquivo."})}
        for k, slug, name, method, path, ok in [("a", "listar", "Listar produtos", "GET", "/produtos", True), ("b", "criar", "Criar produto", "POST", "/produtos", True),
                                                ("c", "foto", "Enviar foto", "POST", "/fotos", False)]
    ],
}


def fulfill(route):
    request = route.request
    path = urlsplit(request.url).path.removeprefix("/api")
    body = json.loads(request.post_data) if request.post_data else None
    if request.method != "GET":
        calls.append((request.method, path, body))
    if path == "/rest-endpoints/bulk-enabled":
        for item in state["endpoints"]:
            if item["id"] in body["ids"]:
                item["enabled"] = body["enabled"]
        return route.fulfill(json={"count": len(body["ids"]), "enabled": body["enabled"]})
    if request.method == "DELETE" and path.startswith("/rest-endpoints/"):
        state["endpoints"] = [item for item in state["endpoints"] if item["id"] != path.rsplit("/", 1)[1]]
        return route.fulfill(status=204)
    if path.startswith("/rest-endpoints/ep-"):
        item = next(item for item in state["endpoints"] if item["id"] == path.rsplit("/", 1)[1])
        item.update(body or {})
        return route.fulfill(json={**item, "headers": [], "urlParams": [], "inputSchema": None, "outputSchema": None, "hooks": {"pre": [], "post": []}})
    if path == "/rest-endpoints/import/preview":
        return route.fulfill(json=PREVIEW)
    if request.method == "POST" and path == "/rest-api-definitions":
        return route.fulfill(json={"id": "def-bling", "name": body["name"], "slug": body["slug"]})
    if path == "/rest-api-definitions/def-bling/instances":
        state["services"].append({**service(9, "x"), "id": "svc-9", "name": body["name"], "definitionId": "def-bling", "baseUrl": body["baseUrl"]})
        state["endpoints"].append({**endpoint(0, 2, enabled=False), "id": "ep-9", "slug": "bling-9", "name": "Listar produtos", "serviceId": "svc-9"})
        return route.fulfill(json={"id": "svc-9"})
    if (request.method, path) == ("POST", "/rest-services"):
        state["services"].append({**service(8, "x"), "id": "svc-8", "name": body["name"], "definitionId": None, "endpointCount": 0, "activeEndpointCount": 0})
        return route.fulfill(status=201, json=state["services"][-1])
    if path.startswith("/rest-services/"):
        item = next(item for item in state["services"] if item["id"] == path.split("/")[2])
        return route.fulfill(json={**item, "headerFields": [], "instanceHeaders": []})
    return route.fulfill(json={
        "/auth/me": {"user": {"id": "local", "name": "QA", "email": "qa@example.test", "role": "user"}},
        "/rest-services": state["services"], "/rest-endpoints": state["endpoints"], "/rest-api-definitions": [DEFINITION],
        "/rest-endpoints/import/official": [OFFICIAL],
        "/installations": [{"id": "rest", "slug": "minhas-apis", "name": "Plugway REST", "transport": "builtin", "status": "ok", "template": None}],
        "/stats/tokens": {"byTool": [{"tool": "call_api_endpoint:loja-0-0", "calls": 40, "errors": 1, "avgMs": 200}, {"tool": "list_api_endpoints", "calls": 900, "errors": 0, "avgMs": 1}]},
    }.get(path, []))


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(channel=args.channel)
    page = browser.new_page(viewport={"width": 1440, "height": 900}, reduced_motion="reduce")
    page.set_default_timeout(20_000)
    page.route("**/api/**", fulfill)
    fits = lambda: page.evaluate("document.documentElement.scrollWidth <= innerWidth")

    # Início: um quarteirão por API, e a busca acha endpoints em todas as instâncias.
    page.goto(args.origin + "/endpoints")
    block = page.get_by_role("region", name="Omie")
    expect(block.get_by_text("3 endpoints em 3 instâncias")).to_be_visible()
    expect(block.get_by_role("link", name="Loja Norte")).to_have_attribute("href", "/endpoints?api=svc-1")
    page.get_by_role("searchbox", name="Buscar API ou endpoint").fill("produto")
    expect(page.get_by_role("region", name="Endpoints encontrados").get_by_role("listitem")).to_have_count(3)

    # Página da API: a mesma operação vira uma linha, com o uso real de cada instância.
    page.goto(args.origin + "/endpoints?api=svc-1")
    street = page.get_by_role("table", name="Omie")
    expect(street.get_by_role("columnheader")).to_have_count(4)
    expect(street.get_by_role("button", name="Listar clientes em Loja Centro: 40 chamadas")).to_be_visible()
    expect(street.get_by_role("button", name="Incluir cliente em Loja Norte: rascunho")).to_be_visible()

    # A linha inteira abre as opções do endpoint, e o painel diz a instância e deixa trocar.
    line = street.get_by_role("row").filter(has=page.get_by_role("button", name="Opções de Listar clientes"))
    options = page.get_by_role("dialog", name="Listar clientes")
    box = line.bounding_box()
    for x in (4, box["width"] - 4):
        line.click(position={"x": x, "y": 4})
        expect(options.get_by_text("Omie, Loja Centro")).to_be_visible()
        page.keyboard.press("Escape")
        expect(options).to_have_count(0)
    street.get_by_role("button", name="Listar clientes em Loja Norte").click()
    expect(options.get_by_text("Omie, Loja Norte")).to_be_visible()
    page.keyboard.press("Escape")
    street.get_by_role("button", name="Opções de Listar clientes").focus()
    page.keyboard.press("Enter")
    expect(options.get_by_role("combobox", name="Instância")).to_be_visible()

    # A sanitização desliga ali mesmo.
    sanitize = options.get_by_role("switch", name="Sanitizar a resposta")
    expect(sanitize).to_be_checked()
    sanitize.click()
    expect(sanitize).not_to_be_checked()
    expect(sanitize).to_be_enabled()
    expect(options.get_by_text("O agente recebe a resposta completa.")).to_be_visible()
    assert calls.pop() == ("PATCH", "/rest-endpoints/ep-0-0", {"responsePolicy": "redacted_body"})
    page.keyboard.press("Escape")

    # Ativação: a faixa muda só a instância da coluna; a escolha limita quais endpoints entram.
    page.get_by_role("button", name="Ativação").click()
    page.get_by_role("switch", name="3 endpoints em Loja Norte, 2 ativos").click()
    expect(page.get_by_role("switch", name="3 endpoints em Loja Norte, 3 ativos")).to_be_checked()
    assert calls.pop() == ("POST", "/rest-endpoints/bulk-enabled", {"ids": ["ep-1-1"], "enabled": True})
    page.get_by_role("checkbox", name="Escolher Buscar produto").click()
    page.get_by_role("button", name="Excluir 1 escolhido de Loja Online").click()
    confirm = page.get_by_role("alertdialog", name="Excluir Buscar produto?")
    expect(confirm.get_by_text("Loja Online")).to_be_visible()
    confirm.get_by_role("button", name="Excluir").click()
    expect(street.get_by_text("não existe aqui")).to_be_visible()
    assert calls.pop() == ("DELETE", "/rest-endpoints/ep-2-2", None)

    # A fachada abre endereço e remoção, com confirmação no próprio painel.
    page.get_by_role("button", name="Abrir Loja Centro: endereço").click()
    sheet = page.get_by_role("dialog", name="Omie, Loja Centro")
    sheet.get_by_role("button", name="Excluir instância").click()
    expect(sheet.get_by_text("Os agentes deixam de chamar 3 endpoints")).to_be_visible()
    sheet.get_by_role("button", name="Cancelar").click()
    page.keyboard.press("Escape")
    assert not calls and fits()

    # A tela do endpoint tem a mesma chave, e a edição só a religa quando o endereço muda.
    page.goto(args.origin + "/endpoints/ep-0-0")
    sanitize = page.get_by_role("switch", name="Sanitizar a resposta")
    expect(sanitize).not_to_be_checked()
    sanitize.click()
    expect(sanitize).to_be_checked()
    expect(sanitize).to_be_enabled()
    assert calls.pop() == ("PATCH", "/rest-endpoints/ep-0-0", {"responsePolicy": "metadata_only"})
    sanitize.click()
    expect(sanitize).not_to_be_checked()
    expect(sanitize).to_be_enabled()
    calls.clear()
    assert fits() and page.evaluate("document.documentElement.scrollHeight <= innerHeight")
    page.goto(args.origin + "/endpoints/ep-0-0/edit")
    expect(sanitize).not_to_be_checked()
    address = page.get_by_role("textbox", name="Endereço do endpoint")
    address.fill("https://api.example.com/v2/clientes")
    expect(sanitize).to_be_checked()
    expect(page.get_by_text("Endereço novo: a sanitização está ligada.")).to_be_visible()
    sanitize.click()
    address.fill("https://api.example.com/v2/clientes/ativos")
    expect(sanitize).not_to_be_checked()
    page.goto(args.origin + "/endpoints/new")
    address.fill("https://api.example.com/v1/audio")
    expect(sanitize).not_to_be_checked()
    page.goto(args.origin + "/endpoints?api=svc-1")

    # Celular: com três instâncias, uma por vez.
    page.set_viewport_size({"width": 320, "height": 640})
    expect(street.get_by_role("columnheader")).to_have_count(2)
    expect(page.get_by_text("2 de 3")).to_be_visible()
    page.get_by_role("button", name="Próxima instância").click()
    expect(page.get_by_role("button", name="Abrir Loja Online: endereço")).to_be_visible()
    street.get_by_role("row").filter(has=page.get_by_role("button", name="Opções de Listar clientes")).click(position={"x": 4, "y": 4})
    expect(options.get_by_text("Omie, Loja Online")).to_be_visible()
    page.keyboard.press("Escape")
    assert fits()

    # Importação: consulta ligada, alteração desligada, instância com cabeçalho completo e ativação no fim.
    page.goto(args.origin + "/endpoints/import?preset=bling")
    expect(page.get_by_role("switch", name="Tirar Listar produtos")).to_be_checked()
    expect(page.get_by_role("switch", name="Incluir Criar produto")).not_to_be_checked()
    expect(page.get_by_text("Usa envio de arquivo.")).to_be_visible()
    assert fits()
    page.get_by_role("button", name="Continuar com 1 endpoint").click()
    page.get_by_label("Nome da instância").fill("Matriz")
    page.get_by_label("Valor de Authorization").fill("abc123")
    saved = calls.pop()[2]
    assert [item["slug"] for item in saved["operations"]] == ["listar"] and saved["headerFields"] == [{"name": "Authorization", "prefix": "Bearer "}], saved
    page.get_by_role("button", name="Criar instância").click()
    page.get_by_role("button", name="Continuar", exact=True).click()
    assert calls.pop() == ("PATCH", "/rest-services/svc-9/headers", [{"name": "Authorization", "value": "Bearer abc123"}])
    assert calls.pop()[2] == {"name": "Bling ERP, Matriz", "slug": "bling-matriz", "baseUrl": "https://api.bling.example/v3"}
    access = page.get_by_role("switch", name="Ler e consultar em Bling ERP, Matriz")
    expect(access).not_to_be_checked()
    access.click()
    expect(access).to_be_checked()
    assert calls.pop()[2] == {"ids": ["ep-9"], "enabled": True}
    expect(page.get_by_role("link", name="Abrir Bling ERP")).to_have_attribute("href", "/endpoints/definitions/def-bling")
    assert fits()

    # Criar sem importar abre a API nova sem recarregar a página.
    page.goto(args.origin + "/endpoints")
    page.get_by_role("button", name="Mais ações").click()
    page.get_by_role("menuitem", name="Criar API sem importar").click()
    page.get_by_role("dialog").get_by_label("Nome").fill("Frete próprio")
    page.get_by_role("dialog").get_by_role("button", name="Criar").click()
    page.wait_for_url("**/endpoints?api=svc-8")
    expect(page.get_by_role("heading", name="Frete próprio", level=1)).to_be_visible()
    browser.close()

print("PASS: APIs em rua, uso por instância, ativação e exclusão em lote, celular e importação em etapas.")
