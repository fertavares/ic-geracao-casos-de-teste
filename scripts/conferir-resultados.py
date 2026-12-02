"""Confere os dados publicados a partir das teclas e resultados por transição."""
import json
from pathlib import Path
from statistics import median
from sys import argv

pasta = Path(argv[1]) if len(argv) > 1 else Path('resultados_controlados')
resumo = json.loads((pasta / 'resumo.json').read_text(encoding='utf-8'))
oraculos = json.loads((pasta / 'oraculos.json').read_text(encoding='utf-8'))
execucoes = [
    json.loads(linha) for linha in (pasta / 'execucoes.jsonl').read_text(encoding='utf-8').splitlines()
]
config = resumo['configuracao']
assert len(oraculos) == 9
assert {(r['fluxo'], r['condicao']) for r in oraculos} == {
    (f, c) for f in ('menu', 'ibge', 'banco')
    for c in ('operante', 'barreira', 'estrutura_alterada')
}
for o in oraculos:
    if o['condicao'] == 'operante':
        assert o['referencia'] == 'saida_observada' and o['status'] == 'atendido'
    elif o['condicao'] == 'estrutura_alterada':
        assert o['referencia'] == 'estrutura_alterada' and o['status'] == 'inconclusivo'
    else:
        status = 'suspeita' if o['fluxo'] == 'menu' else 'falha_funcional'
        assert o['referencia'] == 'saida_ausente' and o['status'] == status
        if o['fluxo'] != 'menu':
            assert o['controleMouse'] is True

assert len(execucoes) == resumo['totalExecucoes'] == 150
assert len({(r['fluxo'], r['condicao'], r['metodo'], r['semente']) for r in execucoes}) == 150
alvos = {'menu': 'M02', 'ibge': 'I08', 'banco': 'B08'}
for r in execucoes:
    total = 0
    teclas_episodio = {}
    cobertas = set()
    primeira = None
    for e in r['eventos']:
        assert e['custo'] == len(e['teclas'])
        total += len(e['teclas'])
        assert e['total'] == total
        episodio = e['episodio']
        teclas_episodio[episodio] = teclas_episodio.get(episodio, 0) + len(e['teclas'])
        assert e['status'] != 'inconclusivo' or e['corteDuranteAcao']
        if e['status'] == 'atendido':
            cobertas.add(e['transicao'])
        if (primeira is None and e['transicao'] == alvos[r['fluxo']]
                and e['status'] in ('suspeita', 'falha_funcional')):
            primeira = total
    assert total == r['total'] <= config['limiteGlobal']
    assert max(teclas_episodio.values(), default=0) <= config['limitePassos']
    assert 1 <= r['episodios'] <= config['episodios']
    assert cobertas == set(r['cobertas'])
    assert primeira == r['primeiraDivergencia']
    assert r['cobertura'] == [
        len({e['transicao'] for e in r['eventos'] if e['status']=='atendido' and e['total']<=corte})
        for corte in config['cortes']
    ]

for caso in resumo['resultados']:
    for metodo, dados in caso['resultados'].items():
        grupo = [r for r in execucoes if r['fluxo'] == caso['fluxo']
                 and r['condicao'] == caso['condicao'] and r['metodo'] == metodo]
        assert set(r['semente'] for r in grupo) == (
            {None} if metodo == 'bfs' else set(config['sementes'])
        )
        assert len(grupo) == dados['n']
        for i, valores in enumerate(dados['cobertura']):
            amostra = [r['cobertura'][i] for r in grupo]
            assert valores == {'mediana':median(amostra), 'min':min(amostra), 'max':max(amostra)}
        amostra = [r['primeiraDivergencia'] for r in grupo if r['primeiraDivergencia'] is not None]
        assert dados['divergencias']['n'] == len(amostra)
        assert dados['divergencias']['teclas'] == (
            {'mediana':median(amostra), 'min':min(amostra), 'max':max(amostra)} if amostra else None
        )

print('150 execuções, quatro marcos de cobertura e nove controles conferidos.')
