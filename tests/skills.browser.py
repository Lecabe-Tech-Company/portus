"""Skill import, scoped publication and compatibility evidence on a narrow screen."""
import argparse
from urllib.parse import urlsplit
from playwright.sync_api import expect, sync_playwright

parser = argparse.ArgumentParser()
parser.add_argument("--origin", default="http://127.0.0.1:3000")
parser.add_argument("--channel", default="msedge")
args = parser.parse_args()
pkg = dict(id="pkg", name="Design", sourceKey="github:example/design", publishedRevisionId=None, publicationVersion=0)
skills = [dict(id=k, key=k, name=k, description="Instruções do projeto", dependencies=[], explicitOnly=False)
          for k in ["design", "audit"]]
rev = dict(id="rev", revision="abc123", provenance={"commit": "abc123"}, artifacts=[], checks=[],
           selectedSkillIds=[], skills=skills)
state = {"imported": False}
errors = []

def api(route):
    req = route.request
    path = urlsplit(req.url).path
    if path == "/api/auth/me":
        data = {"user": {"id": "local", "name": "Pat", "email": "qa@example.test", "role": "user"}}
    elif path == "/api/skills/packages":
        data = [pkg] if state["imported"] else []
    elif path == "/api/skills/imports":
        assert req.post_data_json["source"] == "https://github.com/example/design"
        state["imported"] = True
        data = {"id": "job", "status": "queued"}
    elif path == "/api/skills/imports/job":
        data = {"id": "job", "status": "ready", "packageId": "pkg", "revisionId": "rev"}
    elif path == "/api/skills/packages/pkg":
        data = dict(pkg, revisions=[rev])
    elif path == "/api/skills/packages/pkg/publish":
        if pkg['publicationVersion'] > 0:
            assert req.post_data_json['expectedPublicationVersion'] == 1
            pkg['publicationVersion'] = 2
            rev['selectedSkillIds'] = ['design']
            route.fulfill(status=409, json={'message': 'A publicação mudou. Recarregue o pacote.'})
            return
        assert req.post_data_json == {"revisionId": "rev", "skillIds": ["audit"], "expectedRevisionId": None, "expectedPublicationVersion": 0}
        pkg["publicationVersion"] += 1
        pkg["publishedRevisionId"] = "rev"
        rev["selectedSkillIds"] = ["audit"]
        data = {"publishedRevisionId": "rev"}
    elif path == "/api/skills/revisions/rev/checks":
        fields = req.post_data_json
        assert fields["client"] == "codex" and fields["platform"] == "win32-x64"
        data = dict(fields, id="check", createdAt="2026-01-01T12:00:00Z")
        rev["checks"].append(data)
    else:
        route.fulfill(status=404, json={"message": "Rota indisponível"})
        return
    route.fulfill(json=data)

with sync_playwright() as runtime:
    browser = runtime.chromium.launch(channel=args.channel)
    page = browser.new_page(viewport={"width": 390, "height": 844}, reduced_motion="reduce")
    page.on("pageerror", lambda err: errors.append(str(err)))
    page.route("**/api/**", api)
    page.goto(args.origin + "/skills")
    expect(page.get_by_text("Nenhum pacote importado")).to_be_visible()
    page.get_by_label("Repositório ou comando de instalação").fill("https://github.com/example/design")
    page.get_by_role("button", name="Importar pacote").click()
    page.get_by_role("checkbox", name="audit").check()
    page.get_by_role("button", name="Publicar seleção desta revisão").click()
    expect(page.get_by_text("Seleção publicada.", exact=False)).to_be_visible()
    expect(page.get_by_text("Ainda não testada.", exact=True)).to_have_count(2)
    page.get_by_text("Registrar teste em Windows x64").click()
    page.get_by_label("Versão do cliente").fill("1.0")
    page.get_by_label("Ação testada").fill("Gerar relatório")
    page.get_by_label("O que aconteceu").fill("Relatório salvo no projeto")
    page.get_by_role("button", name="Salvar teste").click()
    expect(page.get_by_text("Relatório salvo no projeto", exact=True)).to_be_visible()
    expect(page.get_by_text("Ainda não testada.", exact=True)).to_have_count(1)
    page.get_by_role('button', name='Publicar seleção desta revisão').click()
    expect(page.get_by_role('alert').filter(has_text='A publicação mudou')).to_be_visible()
    page.get_by_role('button', name='Recarregar seleção publicada').click()
    expect(page.get_by_role('checkbox', name='design')).to_be_checked()
    expect(page.get_by_role('checkbox', name='audit')).not_to_be_checked()
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    assert not errors, errors

    # An import that finishes after navigation must leave the new page and its URL alone.
    page.set_viewport_size({'width': 1366, 'height': 768})
    page.goto(args.origin + '/skills')
    delayed = []
    page.route('**/api/skills/imports', lambda route: delayed.append(route))
    page.get_by_label('Repositório ou comando de instalação').fill('https://github.com/example/design')
    with page.expect_request('**/api/skills/imports'):
        page.get_by_role('button', name='Importar pacote').click()
    page.get_by_role('link', name='Credenciais', exact=True).click()
    page.wait_for_url('**/credentials')
    delayed[0].fulfill(status=202, json={'id': 'later', 'status': 'queued'})
    page.wait_for_load_state('networkidle')
    expect(page).to_have_url(args.origin + '/credentials')
    browser.close()
