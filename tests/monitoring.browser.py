"""Smoke-test the monitoring workflows against a running Plugway web build."""
import argparse
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import expect, sync_playwright

parser = argparse.ArgumentParser()
parser.add_argument("--origin", default="http://127.0.0.1:8080")
parser.add_argument("--channel", default="msedge")
args = parser.parse_args()
metric = dict(calls=12, errors=2, inTokens=24, outTokens=48, totalTokens=72, avgIn=2, avgOut=4,
              avgTotal=6, p95Out=5, maxOut=8, avgMs=19)
days = [dict(day=day, **metric) for day in ["2026-11-30", "2026-12-01"]]
mcps = [dict(mcp=f"conector-{i}", **metric) for i in range(14)]
tools = [dict(tool=f"ferramenta-{i}", discovery=False, **row) for i, row in enumerate(mcps)]
grants = [dict(id="g", name="Equipe")]
usage = dict(days=7, totals=dict(**metric, accountTotalTokens="72", errorRate=1/6, p50Ms=12, p95Ms=25),
             byDay=days, topTools=tools[:10], byMcp=mcps, byGrant=[], installations={"ok": 1}, activeGrants=1,
             **{"from": "2026-11-25", "to": "2026-12-01"})
responses = {
    "/api/auth/me": {"user": {"id": "qa", "role": "user", "name": "QA"}},
    "/api/installations": [dict(id="1", name="Local")], "/api/grants": grants,
    "/api/stats/usage": usage,
    "/api/stats/tokens": dict(days=7, totals=dict(**metric, estimatedShare=0), discovery=metric, execution=metric,
                              byDay=days, byTool=tools, byMcp=mcps, mcps=[r["mcp"] for r in mcps]),
}


def route_api(route):
    url = urlsplit(route.request.url)
    if url.path == "/api/logs":
        following = "before" in parse_qs(url.query)
        start = 10 if following else 0
        records = [dict(id=str(i), mcp="api", tool=f"call-{i}", status="tool_error", durationMs=19,
                        requestBytes=24, responseBytes=32, inputTokens=None, outputTokens=8, grantName="Equipe",
                        discovery=False, error="Erro demonstrativo", createdAt="2026-12-01T00:00:00Z")
                   for i in range(start, start + (2 if following else 10))]
        return route.fulfill(json={"items": records, "nextBefore": None if following else "2026-11-30"})
    route.fulfill(json=responses.get(url.path, []))


with sync_playwright() as p:
    browser = p.chromium.launch(channel=args.channel)
    for width, height in [(1440, 900), (390, 844)]:
        page = browser.new_page(viewport=dict(width=width, height=height), reduced_motion="reduce")
        page.route("**/api/**", route_api)
        errors = []
        page.on("pageerror", lambda exc: errors.append(str(exc)))
        for path in ["/dashboard", "/usage", "/tokens", "/logs"]:
            page.goto(args.origin + path, wait_until="domcontentloaded")
            expect(page.get_by_role("heading", level=1)).to_be_visible()
            if path == "/dashboard":
                group = page.get_by_role("group", name="Plataformas suportadas")
                expect(page.locator("pre")).to_have_count(0)
                for button in group.get_by_role("button").all():
                    button.focus()
                    button.press("Enter")
                    dialog = page.get_by_role("dialog", name="Conectar " + button.inner_text())
                    expect(dialog.locator("pre")).to_be_visible()
                    box = dialog.bounding_box()
                    assert box["x"] >= 0 and box["x"] + box["width"] <= width + 1
                    page.keyboard.press("Escape")
                    expect(button).to_be_focused()
            elif path == "/usage":
                page.get_by_role("tab", name="Conectores").click()
                page.get_by_role("button", name="Próxima página").click()
                expect(page.get_by_text("conector-6", exact=True)).to_be_visible()
            elif path == "/tokens":
                sections = page.get_by_role("tablist", name="Seções da página")
                if sections.is_visible():
                    sections.get_by_role("tab", name="Por dia", exact=True).click()
                day = page.get_by_role("slider", name="Inspecionar dia do gráfico")
                day.press("End")
                expect(day).to_have_attribute("aria-valuetext", "01/12")
                if sections.is_visible():
                    sections.get_by_role("tab", name="Detalhe", exact=True).click()
                expect(page.locator("tbody tr")).to_have_count(6)
                page.get_by_role("tab", name="Por ferramenta").click()
                page.get_by_role("searchbox").fill("ferramenta-13")
                expect(page.locator("tbody tr")).to_have_count(1)
                expect(page.locator("tbody")).to_contain_text("ferramenta-13")
            else:
                rows = page.locator("details")
                calls = rows.locator("summary > span:first-child")
                expect(calls.first).to_have_text("api.call-0")
                rows.first.locator("summary").click()
                expect(rows.first).to_contain_text("Erro demonstrativo")
                rows.first.locator("summary").click()
                history = page.get_by_role("navigation", name="Páginas do histórico")
                active_range = history.locator("[aria-live]")
                next_page = history.get_by_role("button", name="Próxima", exact=True)
                previous_page = history.get_by_role("button", name="Anterior", exact=True)
                seen = []
                for _ in range(12):
                    seen.extend(int(name.removeprefix("api.call-")) for name in calls.all_inner_texts())
                    if not next_page.is_enabled():
                        break
                    current_range = active_range.inner_text()
                    next_page.click()
                    expect(active_range).not_to_have_text(current_range)
                assert seen == list(range(12)), seen
                expect(next_page).to_be_disabled()
                previous_page.click()
                expect(next_page).to_be_enabled()
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), (width, path)
        assert not errors, errors
        page.close()
    browser.close()
print("PASS: six connection popovers, focus return, usage rankings, token search and paged call details at two sizes")
