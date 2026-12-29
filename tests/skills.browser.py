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
          for k in ["design", "audit", *[f"extra-{i}" for i in range(8)], "design-mobile"]]
skills[0].update(name="Design", sourcePath="desktop/design/SKILL.md")
skills[-1].update(name="Design", sourcePath="mobile/design/SKILL.md")
all_ids = [skill["id"] for skill in skills]
rev = dict(id="rev", revision="abc123", provenance={"commit": "abc123"}, artifacts=[], checks=[],
           selectedSkillIds=[], skills=skills)
state = {"imported": False}
errors = []
granted = []

def api(route):
    req = route.request
    path = urlsplit(req.url).path
    if path == "/api/auth/me":
        data = {"user": {"id": "local", "name": "Pat", "email": "qa@example.test", "role": "user"}}
    elif path == "/api/installations":
        data = []
    elif path == "/api/grants" and req.method == "POST":
        granted.append(req.post_data_json)
        data = {"token": "plw_qa", "grant": dict(id="grant", type="token", name=req.post_data_json["name"], tokenPrefix="plw_qa", clientName=None,
                skillIds=req.post_data_json["skillIds"], installations=[], lastUsedAt=None, expiresAt=None, revokedAt=None, createdAt="2026-01-01T12:00:00Z")}
    elif path == "/api/grants":
        data = []
    elif path == "/api/grants/skills":
        data = [dict(skill, packageId="pkg", packageName="Design") for skill in skills] if pkg["publishedRevisionId"] else []
    elif path == "/api/oauth/requests/qa":
        data = {"clientName": "QA", "redirectHost": "localhost", "scopes": [], "skills": skills, "installations": []}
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
        assert req.post_data_json == {"revisionId": "rev", "skillIds": all_ids, "expectedRevisionId": None, "expectedPublicationVersion": 0}
        pkg["publicationVersion"] += 1
        pkg["publishedRevisionId"] = "rev"
        rev["selectedSkillIds"] = all_ids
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
    expect(page.get_by_role("heading", name="Traga a primeira Skill")).to_be_visible()
    page.get_by_role("button", name="Importar Skill").click()
    page.get_by_label("Repositório ou comando de instalação").fill("https://github.com/example/design")
    page.get_by_role("button", name="Importar pacote").click()
    select_all = page.get_by_role("button", name="Todas", exact=True)
    select_none = page.get_by_role("button", name="Nenhuma", exact=True)
    search = page.get_by_role("searchbox", name="Buscar skill por nome, descrição ou grupo")
    sections = page.get_by_role("tablist", name="Seções da página")
    mobile = page.locator('label[title*="mobile/design/SKILL.md"]').get_by_role("checkbox")
    desktop = page.locator('label[title*="desktop/design/SKILL.md"]').get_by_role("checkbox")
    expect(select_all).to_be_visible()
    expect(select_none).to_be_visible()
    expect(page.get_by_text("0 de 11 skills", exact=True)).to_be_visible()
    search.fill("mobile/design")
    mobile.check()
    expect(page.get_by_text("1 de 11 skills", exact=True)).to_be_visible()
    expect(sections.get_by_role("tab", name="Skills (1/11)")).to_be_visible()
    search.fill("")
    expect(page.get_by_role("checkbox", name="extra-7")).to_be_visible()
    page.get_by_role("combobox", name="Grupo", exact=True).select_option("Outras")
    expect(desktop).not_to_be_checked()
    expect(mobile).to_be_checked()
    select_all.focus()
    page.keyboard.press("Space")
    expect(page.get_by_text("11 de 11 skills", exact=True)).to_be_visible()
    expect(desktop).to_be_checked()
    search.fill("desktop/")
    select_none.click()
    expect(page.get_by_text("0 de 11 skills", exact=True)).to_be_visible()
    expect(desktop).not_to_be_checked()
    select_all.click()
    expect(page.get_by_text("11 de 11 skills", exact=True)).to_be_visible()
    search.fill("")
    sections.get_by_role("tab", name="Publicação").click()
    expect(page.get_by_text("11 de 11 Skills selecionadas", exact=True)).to_be_visible()
    page.get_by_role("button", name="Publicar seleção").click()
    expect(page.get_by_text("Seleção publicada.", exact=False)).to_be_visible()
    sections.get_by_role("tab", name="Publicação").click()
    expect(page.get_by_text("Ainda não testada", exact=True)).to_have_count(2)
    page.get_by_text("Registrar teste em Windows x64").click()
    page.get_by_label("Versão do cliente").fill("1.0")
    page.get_by_label("Ação testada").fill("Gerar relatório")
    page.get_by_label("O que aconteceu").fill("Relatório salvo no projeto")
    page.get_by_role("button", name="Salvar teste").click()
    expect(page.get_by_text("Relatório salvo no projeto", exact=True)).to_be_visible()
    expect(page.get_by_text("Ainda não testada", exact=True)).to_have_count(1)
    # A seleção já em uso não precisa ser publicada de novo; mudar a escolha libera o botão.
    expect(page.get_by_role('button', name='Seleção já publicada')).to_be_disabled()
    sections.get_by_role("tab", name="Skills", exact=False).click()
    search.fill("audit")
    page.get_by_role("checkbox", name="audit").uncheck()
    search.fill("")
    sections.get_by_role("tab", name="Publicação").click()
    page.get_by_role('button', name='Publicar seleção').click()
    expect(page.get_by_role('alert').filter(has_text='A publicação mudou')).to_be_visible()
    page.get_by_role('button', name='Recarregar seleção publicada').click()
    expect(page.get_by_text("1 de 11 skills", exact=True)).to_be_visible()
    page.get_by_role("combobox", name="Grupo", exact=True).select_option("Outras")
    expect(desktop).to_be_checked()
    expect(mobile).not_to_be_checked()
    expect(page.get_by_role('checkbox', name='audit')).not_to_be_checked()
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    assert not errors, errors

    # The shelf lists each published skill and keeps unpublished packages one tap away.
    page.goto(args.origin + '/skills')
    shelf = page.get_by_role('list', name='Skills publicadas')
    expect(shelf.get_by_role('listitem')).to_have_count(11)
    expect(page.get_by_role('heading', name='Falta publicar')).to_have_count(0)
    page.get_by_role('searchbox', name='Buscar Skill').fill('audit')
    expect(shelf.get_by_role('listitem')).to_have_count(1)
    expect(shelf.get_by_role('link')).to_have_attribute('href', '/skills/pkg?skill=audit')
    pkg['publishedRevisionId'] = None
    page.reload()
    expect(page.get_by_role('region', name='Falta publicar').get_by_role('link')).to_have_attribute('href', '/skills/pkg')
    pkg['publishedRevisionId'] = 'rev'
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")

    # Reopen a failed import from the old importer and retry it without having to paste the URL again.
    page.route('**/api/skills/imports/old-failure', lambda route: route.fulfill(json={
        'id': 'old-failure', 'source': 'https://github.com/example/design', 'status': 'failed',
        'error': 'Skills têm o mesmo nome. Use uma distribuição com nomes distintos.',
    }))
    page.goto(args.origin + '/skills?import=old-failure')
    expect(page.get_by_label('Repositório ou comando de instalação')).to_have_value('https://github.com/example/design')
    expect(page.get_by_role('alert').filter(has_text='Tente novamente para revisar as pastas')).to_be_visible()
    page.get_by_role('button', name='Tentar novamente', exact=True).click()
    page.wait_for_url('**/skills/pkg?revision=rev')

    # A user can keep both homonyms and resolve a broken alias from the preview.
    variant_keys = {'design': 'design@' + 'a' * 64, 'design-mobile': 'design@' + 'b' * 64}
    aliases = [
        dict(id='ask', key='ask', name='ask', description='Atalho', dependencies=['design'], explicitOnly=True),
        dict(id='guide', key='guide', name='guide', description='Atalho', dependencies=['ask'], explicitOnly=True),
        dict(id='start', key='start', name='start', description='Atalho', dependencies=['audit', *variant_keys.values()], explicitOnly=True),
    ]
    page.route('**/api/skills/packages/aliases', lambda route: route.fulfill(json=dict(pkg, id='aliases', revisions=[
        dict(rev, selectedSkillIds=[], skills=[dict(s, key=variant_keys.get(s['id'], s['key'])) for s in skills] + aliases)
    ])))
    page.goto(args.origin + '/skills/aliases')
    search.fill('start')
    expect(page.locator('label[title*="Também requer: audit, desktop/design/SKILL.md, mobile/design/SKILL.md"]')).to_be_visible()
    page.get_by_role('checkbox', name='start').check()
    sections.get_by_role('tab', name='Publicação').click()
    expect(page.get_by_text('Esta seleção também requer desktop/design/SKILL.md, audit, mobile/design/SKILL.md.', exact=True)).to_be_visible()
    page.get_by_role('button', name='Incluir dependências').click()
    sections.get_by_role('tab', name='Skills', exact=False).click()
    search.fill('audit')
    expect(page.get_by_role('checkbox', name='audit')).to_be_checked()
    select_all.click()
    sections.get_by_role('tab', name='Publicação').click()
    publish = page.get_by_role('button', name='Publicar seleção')
    expect(publish).to_be_disabled()
    page.get_by_role('button', name='Remover esses atalhos da seleção').click()
    expect(publish).to_be_enabled()
    expect(page.get_by_text('12 de 14 Skills selecionadas', exact=True)).to_be_visible()

    # An import that finishes after navigation must leave the new page and its URL alone.
    page.set_viewport_size({'width': 1366, 'height': 768})
    page.goto(args.origin + '/skills')
    page.get_by_role('button', name='Importar Skill').click()
    delayed = []
    page.route('**/api/skills/imports', lambda route: delayed.append(route))
    page.get_by_label('Repositório ou comando de instalação').fill('https://github.com/example/design')
    with page.expect_request('**/api/skills/imports'):
        page.get_by_role('button', name='Importar pacote').click()
    page.get_by_role('button', name='Continuar em segundo plano').click()
    expect(page.get_by_role('status').filter(has_text='Importando https://github.com/example/design')).to_be_visible()
    page.get_by_role('button', name='Conectores', exact=True).click()
    page.get_by_role('link', name='Credenciais', exact=True).click()
    page.wait_for_url('**/credentials')
    delayed[0].fulfill(status=202, json={'id': 'later', 'status': 'queued'})
    page.wait_for_load_state('networkidle')
    expect(page).to_have_url(args.origin + '/credentials')
    # A new token and the OAuth consent grant only the selected IDs, including when names repeat.
    page.goto(args.origin + "/oauth/consent?req=qa")
    # Consent starts with no skill granted; the list opens on demand.
    expect(page.get_by_text("Nenhuma das 11 liberada.", exact=True)).to_be_visible()
    page.get_by_role("button", name="Escolher skills").click()
    expect(select_all).to_have_count(0)
    search.fill("audit")
    page.get_by_role("button", name="Marcar estes (1)").click()
    search.fill("Design")
    expect(desktop).not_to_be_checked()
    expect(mobile).not_to_be_checked()
    mobile.check()
    expect(desktop).not_to_be_checked()
    search.fill("")
    expect(page.get_by_text("2 de 11 skills", exact=True)).to_be_visible()

    page.goto(args.origin + "/credentials/new")
    page.get_by_label("Nome").fill("QA")
    page.get_by_role("group", name="O que pode usar").get_by_role("button", name="Skills").click()
    expect(page.get_by_text("0 de 11 liberadas", exact=True)).to_be_visible()
    expect(page.get_by_role("button", name="Liberar tudo")).to_be_visible()
    skill_search = page.get_by_role("searchbox", name="Buscar Skill")
    desktop_switch = page.get_by_role("switch", name="Design (desktop/design/SKILL.md)")
    mobile_switch = page.get_by_role("switch", name="Design (mobile/design/SKILL.md)")
    skill_search.fill("audit")
    page.get_by_role("button", name="Liberar estes resultados (1)").click()
    skill_search.fill("Design")
    expect(desktop_switch).not_to_be_checked()
    expect(mobile_switch).not_to_be_checked()
    mobile_switch.click()
    expect(mobile_switch).to_be_checked()
    expect(desktop_switch).not_to_be_checked()
    skill_search.fill("")
    expect(page.get_by_text("2 de 11 liberadas", exact=True)).to_be_visible()
    page.get_by_role("button", name="Criar token").click()
    expect(page.get_by_text("plw_qa", exact=True)).to_be_visible()
    assert sorted(granted[0]["skillIds"]) == ["audit", "design-mobile"] and granted[0]["installations"] == [], granted
    browser.close()
print("PASS: skill import, grouped selection, publication, compatibility evidence, homonyms, aliases and grant scoping")
