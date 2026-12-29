"""Exercises a searchable select inside the new-token form and settings disclosures."""
import argparse
from urllib.parse import urlsplit
from playwright.sync_api import expect, sync_playwright

parser = argparse.ArgumentParser()
parser.add_argument("--origin", default="http://127.0.0.1:8080")
parser.add_argument("--channel", default="msedge")
args = parser.parse_args()
user = {"id": "qa", "name": "Teste", "email": "qa@example.test", "role": "user",
        "createdAt": "2026-01-02T00:00:00Z", "mfaEnabled": False}

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel=args.channel)
    for width in (390, 1440):
        page = browser.new_page(viewport={"width": width, "height": 844})
        page.route("**/api/**", lambda route: route.fulfill(json=
            {"user": user} if urlsplit(route.request.url).path == "/api/auth/me" else []))
        page.goto(args.origin + "/credentials/new", wait_until="domcontentloaded")
        form = page.get_by_role("heading", name="Novo token")
        trigger = page.get_by_role("combobox", name="Validade")
        trigger.focus()
        page.keyboard.press("ArrowDown")
        search = page.get_by_placeholder("Buscar opção…")
        expect(search).to_be_focused()
        search.fill("sem resultado")
        expect(page.get_by_role("status", name="").filter(has_text="Nenhuma opção encontrada")).to_be_visible()
        search.fill("90")
        page.keyboard.press("Enter")
        expect(trigger).to_contain_text("90 dias")
        expect(trigger).to_be_focused()
        trigger.click()
        search.fill("nao expira")
        expect(page.get_by_role("option")).to_have_count(1)
        page.keyboard.press("Enter")
        expect(trigger).to_contain_text("Não expira")
        expect(trigger).to_be_focused()
        trigger.click()
        page.keyboard.press("Escape")
        expect(trigger).to_be_focused()
        expect(search).to_have_count(0)
        expect(form).to_be_visible()
        page.get_by_role("button", name="Cancelar").click()
        page.goto(args.origin + "/settings#mfa", wait_until="domcontentloaded")
        expect(page.locator("#mfa")).to_have_attribute("open", "")
        password = page.locator("summary").filter(has_text="Senha")
        password.focus()
        page.keyboard.press("Enter")
        expect(page.get_by_label("Senha atual")).to_be_visible()
        if width == 1440:
            account = page.get_by_role("button", name="Conta: Teste")
            account.focus()
            page.keyboard.press("Enter")
            expect(page.get_by_role("menuitem", name="Configurações da conta")).to_be_visible()
            page.keyboard.press("Escape")
            expect(account).to_be_focused()
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        page.close()
    browser.close()
    print("PASS searchable form field, accent folding, no results, selection, Escape, focus, MFA link and settings disclosures")
