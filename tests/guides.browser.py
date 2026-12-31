"""Guides: every article opens, search with accents and without results, unknown address, signed-in header and layout at two sizes."""
import argparse

from playwright.sync_api import expect, sync_playwright

parser = argparse.ArgumentParser()
parser.add_argument("--origin", default="http://127.0.0.1:8080")
parser.add_argument("--channel", default="msedge")
args = parser.parse_args()

with sync_playwright() as p:
    browser = p.chromium.launch(channel=args.channel, headless=True)
    for size in [dict(width=1440, height=768), dict(width=320, height=700)]:
        page = browser.new_page(viewport=size)
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        fits = lambda: page.evaluate("document.documentElement.scrollWidth <= innerWidth")

        page.goto(f"{args.origin}/guides")
        search = page.get_by_role("searchbox", name="O que você quer fazer?")
        links = page.locator('main a[href^="/guides/"]')
        addresses = links.evaluate_all("links => links.map(link => link.getAttribute('href'))")
        assert len(addresses) == len(set(addresses)) == 12, addresses

        search.fill("emissao de nota")
        expect(links.first).to_contain_text("Focus NFe")
        search.fill("zzzz")
        page.get_by_role("button", name="Ver todos os guias").click()
        expect(search).to_have_value("")
        expect(links).to_have_count(12)

        for address in addresses:
            page.goto(args.origin + address)
            expect(page.get_by_role("heading", level=1)).to_be_visible()
            assert page.locator("article ol > li").count() >= 3, address
            assert fits(), f"{address} overflows at {size['width']}"

        page.goto(f"{args.origin}/guides/nao-existe")
        expect(page.get_by_text("Este guia não existe")).to_be_visible()
        page.get_by_role("link", name="Ver todos os guias").click()
        expect(search).to_be_visible()

        # Visitante: o logo leva à página inicial. Quem já entrou volta ao painel, sem parecer que saiu.
        header = page.get_by_role("banner")
        expect(header.get_by_role("link", name="Entrar")).to_be_visible()
        expect(header.get_by_role("link", name="Plugway")).to_have_attribute("href", "/")
        page.route("**/api/auth/me", lambda route: route.fulfill(json={"user": {"id": "qa", "name": "QA", "email": "qa@example.test", "role": "user"}}))
        for address in ["/guides", "/terms", "/"]:
            page.goto(args.origin + address)
            expect(header.get_by_role("link", name="Abrir painel")).to_have_attribute("href", "/dashboard")
            expect(header.get_by_role("link", name="Plugway")).to_have_attribute("href", "/dashboard")
            expect(header.get_by_role("link", name="Entrar")).to_have_count(0)
            assert fits(), f"{address} overflows at {size['width']} when signed in"
        assert not errors, errors
        page.close()
    browser.close()
print("PASS: twelve guides, search, unknown address and layout at two sizes")
