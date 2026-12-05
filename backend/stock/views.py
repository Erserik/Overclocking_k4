"""HTTP-слой: тонкие обёртки над `services` (режим C) и стендом режимов (`modes`, `experiment`)."""
import json
import uuid

from django.conf import settings
from rest_framework.decorators import api_view
from rest_framework.response import Response

from . import modes, services
from .models import Order


def _reply(result):
    code, payload = result
    return Response(payload, status=code)


@api_view(['GET'])
def products(request):
    return Response(services.products_payload())


@api_view(['GET', 'PUT', 'DELETE'])
def seed(request):
    """Исходные данные склада: жюри меняет количество и цену, добавляет свои товары; N1, P1, F1 остаются."""
    if request.method == 'GET':
        return Response(services.seed_payload())
    if request.method == 'DELETE':
        return _reply(services.restore_seed())
    return _reply(services.set_seed((request.data or {}).get('rows')))


@api_view(['POST'])
def reset(request):
    return Response({'ok': True, 'products': services.reset()})


@api_view(['GET'])
def check(request):
    return Response(services.check())


@api_view(['GET', 'POST'])
def orders(request):
    if request.method == 'GET':
        return Response([services.order_payload(o) for o in Order.objects.all()[:200]])
    data = request.data or {}
    return _reply(services.confirm(data.get('lines'), data.get('key'), str(data.get('session') or '')[:60]))


@api_view(['GET'])
def order_detail(request, pk):
    order = Order.objects.filter(pk=pk).first()
    if order is None:
        return Response({'error': 'not_found', 'message': 'Заказ не найден'}, status=404)
    return Response(services.order_payload(order))


@api_view(['POST'])
def order_cancel(request, pk):
    data = request.data or {}
    return _reply(services.cancel(pk, data.get('op_id'), str(data.get('session') or '')[:60]))


@api_view(['POST'])
def order_issue(request, pk):
    data = request.data or {}
    return _reply(services.issue(pk, data.get('op_id'), data.get('lines'), str(data.get('session') or '')[:60]))


@api_view(['GET'])
def journal(request):
    after = request.query_params.get('after')
    if after not in (None, '') and not str(after).isdecimal():     # «²»: isdigit() пропускает, int() падает
        return Response({'error': 'validation', 'fields': {'after': 'Номер события — целое число'}}, status=400)
    return Response(services.journal(request.query_params.get('sku'), request.query_params.get('order'),
                                     after=after))


@api_view(['POST'])
def arena_race(request):
    """Два менеджера одновременно: режим A/B/C, порядок xy/yx/together. Склад перед гонкой — исходный."""
    data = request.data or {}
    mode = str(data.get('mode') or 'C').upper()
    order = str(data.get('order') or 'together')
    if mode not in modes.MODES or order not in modes.ORDERS:
        return Response({'error': 'validation', 'fields': {'mode': 'A, B или C', 'order': 'xy, yx или together'}},
                        status=400)
    x_lines = (data.get('x') or {}).get('lines') or [{'sku': 'N1', 'qty': 4}, {'sku': 'P1', 'qty': 1}]
    y_lines = (data.get('y') or {}).get('lines') or [{'sku': 'N1', 'qty': 3}, {'sku': 'F1', 'qty': 1}]
    for name, lines in (('x', x_lines), ('y', y_lines)):
        _merged, errors = services.parse_lines(lines)
        if errors:
            return Response({'error': 'validation', 'fields': {f'{name}.{k}': v for k, v in errors.items()}},
                            status=400)
    if data.get('reset', True):
        services.reset()
    keys = {'X': f'arena-X-{uuid.uuid4().hex[:8]}', 'Y': f'arena-Y-{uuid.uuid4().hex[:8]}'}
    results, log = modes.run_pair(
        mode, [{'op': 'confirm', 'lines': x_lines, 'key': keys['X']}],
        [{'op': 'confirm', 'lines': y_lines, 'key': keys['Y']}], order)
    out = []
    for session in ('X', 'Y'):
        r = results[session][0] if results[session] else {}
        out.append({'session': session, 'manager': 'Менеджер 1' if session == 'X' else 'Менеджер 2',
                    'ok': r.get('ok', False), 'code': r.get('code'), 'order_id': r.get('order_id'),
                    'order_number': r.get('order_number'), 'error': r.get('error'), 'key': keys[session],
                    'lines': x_lines if session == 'X' else y_lines})
    return Response({'mode': mode, 'order': order, 'results': out, 'products': services.products_payload(),
                     'oversold': modes.oversold(), 'check': services.check(), 'log': log})


@api_view(['POST'])
def arena_replay(request):
    """«Потерянный ответ»: повтор подтверждения с тем же ключом в выбранном режиме."""
    data = request.data or {}
    mode = str(data.get('mode') or 'C').upper()
    key, lines = data.get('key'), data.get('lines')
    session = str(data.get('session') or 'повтор')[:60]
    results, log = modes.run_pair(mode, [{'op': 'confirm', 'lines': lines, 'key': key}], [], 'xy')
    r = results['X'][0] if results['X'] else {}
    return Response({'mode': mode, 'result': r, 'products': services.products_payload(),
                     'oversold': modes.oversold(), 'check': services.check(), 'log': log, 'session': session})


@api_view(['GET'])
def experiment(request):
    path = settings.EXPERIMENT_DIR / 'results.json'
    if not path.exists():
        return Response({'error': 'not_run', 'message': 'Эксперимент ещё не запускали: python manage.py experiment'},
                        status=404)
    return Response(json.loads(path.read_text(encoding='utf-8')))
