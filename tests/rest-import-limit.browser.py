"""PORT-62: importação excessiva mostra a recusa no passo de seleção."""
import argparse
import os
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

parser = argparse.ArgumentParser()
parser.add_argument('--origin', required=True)
parser.add_argument('--channel', default='chrome')
args = parser.parse_args()

operations = [{
    'key': f'pedido-{i}', 'slug': f'pedido-{i}', 'name': f'Consultar pedido {i}', 'description': '',
    'method': 'GET', 'path': f'/pedidos/{i}', 'tags': [], 'urlParams': [], 'suggestedHeaders': [],
    'inputSchema': None, 'outputSchema': None, 'compatible': True, 'warnings': [], 'slugConflict': False,
} for i in range(1001)]
preview = {
    'detectedFormat': 'openapi3', 'detectedFramework': 'Catálogo', 'specUrl': None,
    'servers': ['https://api.example.test'], 'warnings': [],
    'serviceSuggestion': {'name': 'Pedidos', 'slug': 'pedidos', 'description': '', 'baseUrl': 'https://api.example.test',
                          'docsUrl': 'https://docs.example.test', 'sourceFormat': 'openapi3'},
    'authSchemes': [], 'summary': {'total': 1001, 'compatible': 1001, 'incompatible': 0, 'truncated': False},
    'matchedService': None, 'maxCommitOperations': None, 'operations': operations,
}
model = {'slug': 'pedidos', 'name': 'Pedidos', 'category': 'ERP', 'summary': 'Pedidos.', 'authentication': 'none',
         'docsUrl': 'https://docs.example.test', 'setup': '', 'operations': []}


def fulfill(route):
    request = route.request
    path = urlsplit(request.url).path.removeprefix('/api')
    if path == '/rest-endpoints/import/preview':
        return route.fulfill(json=preview)
    if path == '/rest-api-definitions' and request.method == 'POST':
        assert len(request.post_data_json['operations']) == 1001
        return route.fulfill(status=400, json={'message': 'Selecione no máximo 1000 endpoints por importação.', 'statusCode': 400})
    return route.fulfill(json={
        '/auth/me': {'user': {'id': 'local', 'name': 'Teste', 'email': 'teste@example.test', 'role': 'user'}},
        '/rest-endpoints/import/official': [model], '/rest-api-definitions': [],
    }.get(path, []))


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(channel=args.channel)
    page = browser.new_page(viewport={'width': 1440, 'height': 900}, reduced_motion='reduce')
    page.route('**/api/**', fulfill)
    page.goto(args.origin + '/endpoints/import?preset=pedidos')
    button = page.get_by_role('button', name='Continuar com 1.001 endpoints')
    expect(button).to_be_visible(timeout=60000)
    evidence = os.environ.get('IMPORT_LIMIT_EVIDENCE')
    if evidence:
        page.screenshot(path=str(Path(evidence) / 'import-before.png'))
        page.set_viewport_size({'width': 320, 'height': 640})
        page.screenshot(path=str(Path(evidence) / 'import-mobile-before.png'))
        page.set_viewport_size({'width': 1440, 'height': 900})
    button.click()
    expect(page.get_by_text('Selecione no máximo 1000 endpoints por importação.')).to_be_visible()
    if evidence:
        page.screenshot(path=str(Path(evidence) / 'import-after.png'))
    page.set_viewport_size({'width': 320, 'height': 640})
    expect(page.get_by_text('Selecione no máximo 1000 endpoints por importação.')).to_be_visible()
    if evidence:
        page.screenshot(path=str(Path(evidence) / 'import-mobile-after.png'))
    browser.close()
print('PASS: a recusa aparece na seleção de endpoints.')
