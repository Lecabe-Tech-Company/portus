"""Connection access: per-tool, per-API and per-connector switches save at once, in order, with undo and rollback."""
import argparse
import time
from urllib.parse import urlsplit
from playwright.sync_api import expect, sync_playwright

parser = argparse.ArgumentParser()
parser.add_argument("--origin", default="http://127.0.0.1:3000")
parser.add_argument("--channel", default="msedge")
args = parser.parse_args()

def service(name):
    return {"id": name, "slug": name.lower(), "name": name}
def endpoint(key, api):
    return {"id": key, "slug": key, "name": key, "method": "GET", "url": f"https://api.example.test/{key}", "enabled": True, "service": service(api)}
installations = [
    {"id": "gh", "slug": "github", "name": "GitHub", "logoUrl": None, "transport": "http", "status": "ok", "toolCount": 3,
     "tools": [{"name": n, "description": n, "readOnly": n.startswith("list")} for n in ["list_issues", "create_issue", "delete_repo"]]},
    {"id": "rest", "slug": "plugway-rest", "name": "Plugway REST", "logoUrl": None, "transport": "builtin", "status": "ok", "toolCount": 4, "tools": [],
     "endpoints": [endpoint("clientes", "Vendas"), endpoint("pedidos", "Vendas"), endpoint("cep", "Correios")]},
]
def scope(key, tools=None, endpoints=None):
    item = next(i for i in installations if i["id"] == key)
    return {**{k: item[k] for k in ("id", "slug", "name", "transport", "status", "toolCount")}, "allowedTools": tools, "allowedEndpoints": endpoints}
# "apagado" is an endpoint that no longer exists: the server refuses a save that still lists it.
grant = {"id": "g1", "type": "token", "name": "n8n", "tokenPrefix": "plw_abcd", "clientName": None, "skillIds": [], "allowAdminTools": False,
         "lastUsedAt": None, "expiresAt": None, "revokedAt": None, "createdAt": "2026-01-01T12:00:00Z", "calls30d": 0,
         "installations": [scope("gh"), scope("rest", endpoints=["clientes", "cep", "apagado"])]}
patches, overlapped, mode = [], [], {"fail": False, "delay": 0}

def api(route):
    req, path = route.request, urlsplit(route.request.url).path
    if path == "/api/auth/me":
        return route.fulfill(json={"user": {"id": "local", "name": "Pat", "email": "qa@example.test", "role": "user"}})
    if path == "/api/installations":
        return route.fulfill(json=installations)
    if path == "/api/grants":
        return route.fulfill(json=[grant])
    if path == "/api/grants/skills":
        return route.fulfill(json=[])
    if path == "/api/grants/g1" and req.method == "PATCH":
        if mode["fail"]:
            return route.fulfill(status=503, json={"message": "Serviço indisponível."})
        patches.append({i["installationId"]: i for i in req.post_data_json["installations"]})
        time.sleep(mode["delay"])
        return route.fulfill(json=grant)
    route.fulfill(status=404, json={"message": "Rota indisponível"})

with sync_playwright() as runtime:
    browser = runtime.chromium.launch(channel=args.channel)
    for width, height in [(1440, 768), (390, 844)]:
        patches.clear()
        mode.update(fail=False, delay=0)
        page = browser.new_page(viewport={"width": width, "height": height})
        errors = []
        page.on("pageerror", lambda err: errors.append(str(err)))
        page.route("**/api/**", api)
        in_flight = [0]
        def started(req):
            if req.method == "PATCH":
                in_flight[0] += 1
                overlapped.append(in_flight[0])
        def finished(req):
            if req.method == "PATCH":
                in_flight[0] -= 1
        page.on("request", started)
        page.on("requestfinished", finished)
        page.goto(args.origin + "/credentials/g1")
        detail = page.get_by_role("region", name="Detalhe")
        expect(detail.get_by_role("heading", name="n8n")).to_be_visible()

        # One tool off: the rest stays listed, and new tools are no longer let in.
        detail.get_by_title("Escolher ferramentas de GitHub").click()
        future = page.get_by_role("switch", name="Liberar novas automaticamente")
        expect(future).to_be_checked()
        page.get_by_role("switch", name="delete_repo").click()
        expect(future).not_to_be_checked()
        expect(page.get_by_text("2 de 3 liberadas", exact=True)).to_be_visible()
        page.wait_for_timeout(300)
        assert sorted(patches[-1]["gh"]["allowedTools"]) == ["create_issue", "list_issues"], patches[-1]
        assert sorted(patches[-1]["rest"]["allowedEndpoints"]) == ["cep", "clientes"], "a deleted endpoint must not block the save"
        page.get_by_role("button", name="Desfazer").click()
        expect(future).to_be_checked()
        page.wait_for_timeout(300)
        assert patches[-1]["gh"]["allowedTools"] is None, patches[-1]
        page.get_by_role("button", name="Só leitura").click()
        expect(page.get_by_text("1 de 3 liberadas", exact=True)).to_be_visible()

        # Fast toggles with a slow server: one request at a time, and the last choice wins.
        mode["delay"] = .3
        create = page.get_by_role("switch", name="create_issue")
        for _ in range(5):
            create.click()
        expect(create).to_be_checked()
        page.wait_for_timeout(1500)
        assert sorted(patches[-1]["gh"]["allowedTools"]) == ["create_issue", "list_issues"], patches[-1]
        assert max(overlapped) == 1, overlapped
        mode["delay"] = 0

        # A refused change goes back to what is saved.
        mode["fail"] = True
        create.click()
        expect(page.get_by_text("A mudança não foi salva.", exact=False)).to_be_visible()
        expect(create).to_be_checked()
        mode["fail"] = False

        # REST: a switch per API and per endpoint.
        page.get_by_role("button", name="Voltar" if width < 1024 else "Conexões", exact=True).last.click()
        detail.get_by_title("Escolher endpoints de Plugway REST").click()
        sales = page.get_by_role("switch", name="Tudo de Vendas")
        expect(sales).to_have_attribute("aria-checked", "mixed")
        sales.click()
        expect(page.get_by_role("switch", name="pedidos")).to_be_checked()
        page.get_by_role("switch", name="cep").click()
        page.wait_for_timeout(300)
        assert sorted(patches[-1]["rest"]["allowedEndpoints"]) == ["clientes", "pedidos"], patches[-1]

        # Turning a connector off and on again brings back what was chosen in it.
        page.get_by_role("button", name="Voltar" if width < 1024 else "Conexões", exact=True).last.click()
        connector = detail.get_by_role("switch", name="Plugway REST")
        connector.click()
        expect(connector).not_to_be_checked()
        page.wait_for_timeout(300)
        assert "rest" not in patches[-1], patches[-1]
        connector.click()
        page.wait_for_timeout(300)
        assert sorted(patches[-1]["rest"]["allowedEndpoints"]) == ["clientes", "pedidos"], patches[-1]
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        assert not errors, errors
        page.close()
    browser.close()
print("PASS connection access: tool, API and connector switches, order, undo, rollback and stale endpoints")
