"""Exercise every application route at desktop and mobile widths, including API failure states."""
import argparse
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import expect, sync_playwright

parser = argparse.ArgumentParser()
parser.add_argument("--origin", default="http://127.0.0.1:3000")
parser.add_argument("--channel", default="msedge")
args = parser.parse_args()
root = Path(__file__).resolve().parents[1] / "apps/web/app"
routes = sorted({"/" + "/".join("fixture" if p == "[id]" else p for p in page.parent.relative_to(root).parts
                                 if not p.startswith("(")) for page in root.rglob("page.tsx")})
user = {"id": "fixture", "name": "QA", "email": "qa@example.test", "role": "admin", "mfaEnabled": False}
def fixture(route):
    path = urlsplit(route.request.url).path
    if path == "/api/auth/me":
        route.fulfill(json={"user": user})
    elif path.startswith("/api/oauth/requests/"):
        route.fulfill(json={"clientName": "QA", "redirectHost": "example.test", "scopes": [], "skills": [], "installations": []})
    else:
        route.fulfill(status=503, json={"message": "Serviço temporariamente indisponível."})

with sync_playwright() as runtime:
    browser = runtime.chromium.launch(channel=args.channel)
    page = browser.new_page(reduced_motion="reduce")
    errors = []
    page.on("pageerror", lambda err: errors.append(str(err)))
    page.route("**/api/**", fixture)
    for width, height in [(390, 844), (1366, 768)]:
        page.set_viewport_size({"width": width, "height": height})
        if width == 1366:
            page.add_init_script("localStorage.setItem('plugway-theme', 'dark')")
        for route in routes:
            url = args.origin + route + ("?req=qa" if route == "/oauth/consent" else "")
            response = page.goto(url, wait_until="networkidle")
            assert response and response.ok, (route, width, response.status if response else None)
            expect(page.locator("body")).not_to_have_text("")
            if route == '/login':
                submit = page.locator('button[type=submit]')
                expect(submit).to_be_visible()
                assert submit.evaluate(r'''button => {
                    const luminance = css => {
                      const channels = css.match(/[\\d.]+/g).slice(0, 3).map(Number).map(value => value / 255)
                        .map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4);
                      return .2126 * channels[0] + .7152 * channels[1] + .0722 * channels[2];
                    };
                    const style = getComputedStyle(button);
                    const values = [style.color, style.backgroundColor].map(luminance).sort((a,b) => a-b);
                    return (values[1] + .05) / (values[0] + .05) >= 4.5;
                }'''), (route, width, 'submit contrast')
            assert not errors, (route, width, errors)
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), (route, width, "overflow")
    browser.close()
    print(f"PASS {len(routes)} route shells at both viewport sizes with API recovery states")
