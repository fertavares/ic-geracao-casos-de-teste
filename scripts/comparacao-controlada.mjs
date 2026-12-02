import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';
import { Aprendiz } from '../src/aprendiz.mjs';
import { Executor } from '../src/navegador.mjs';
import { chaveEstado, confereEstado, habilitadas, julgar, modelos } from '../src/modelos.mjs';
import { casos, paginaControle } from './paginas-controle.mjs';

const configuracao = {
  alpha: 0.1, gamma: 0.9, epsilon: 0.2,
  limiteGlobal: 80, limitePassos: 24, episodios: 8, maxTabsPorBusca: 24,
  timeoutMs: 120, pausaTeclaMs: 0, pausaTransicaoMs: 0,
  viewport: { width: 1363, height: 936 },
  cortes: [12, 24, 40, 80],
  sementes: Array.from({length: 12}, (_, indice) => 20261015 + 7919 * indice)
};
const alvos = { menu: 'M02', ibge: 'I08', banco: 'B08' };
const preparos = { menu: ['M01'], ibge: ['I01'], banco: ['B01'] };

function proximaBfs(modelo, atual, tentadas, bloqueadas) {
  const fila = [{estado: atual, primeira: null}];
  const vistos = new Set([atual]);
  for (const {estado, primeira} of fila) {
    for (const transicao of habilitadas(modelo, estado)) {
      if (bloqueadas.has(transicao.id)) continue;
      const inicio = primeira ?? transicao;
      if (!tentadas.has(transicao.id)) return inicio;
      if (!vistos.has(transicao.to)) {
        vistos.add(transicao.to);
        fila.push({estado: transicao.to, primeira: inicio});
      }
    }
  }
  return null;
}

async function comPagina(browser, caso, limite, executar) {
  const model = {...modelos[caso.fluxo], url: `http://127.0.0.1:4173/${caso.fluxo}`};
  const contexto = await browser.newContext({viewport:configuracao.viewport});
  try {
    const page = await contexto.newPage();
    await page.route('**/*', rota => rota.request().url() === model.url
      ? rota.fulfill({contentType:'text/html; charset=utf-8', body:paginaControle(caso)})
      : rota.abort());
    await page.goto(model.url);
    const executor = new Executor(page, model, {...configuracao, limitePassos: limite});
    executor.phase = 'teste';
    return await executar(executor, model, page);
  } finally {
    await contexto.close();
  }
}

async function conferirOraculo(browser, caso) {
  return comPagina(browser, caso, configuracao.limitePassos, async (executor, modelo, page) => {
    const target = modelo.transicoes.find(t => t.id === alvos[caso.fluxo]);
    let before = await executor.obs();
    if (caso.condicao === 'estrutura_alterada') {
      const seletorAusente = {menu:'.toggle-main-navigation',ibge:'.fontes-container',banco:'#map'};
      assert.equal(await page.locator(seletorAusente[caso.fluxo]).count(), 0);
      const {status} = julgar(modelo, target, before, before);
      assert.equal(status, 'inconclusivo');
      return {...caso, transicao:target.id, referencia:'estrutura_alterada', status};
    }
    for (const id of preparos[caso.fluxo]) {
      const transicao = modelo.transicoes.find(t => t.id === id);
      const r = await executor.executar(transicao, before);
      assert.equal(r.status, 'atendido');
      before = r.after;
    }
    const r = await executor.executar(target, before);
    const ativo = await page.evaluate(() => document.activeElement.id);
    const medir = {
      menu: async () => await page.locator('nav').isVisible() && ativo === 'primeiro',
      ibge: async () => await page.locator('#valor').isVisible()
        && (await page.locator('#valor').textContent()) === '2010: 98,20 %' && ativo === 'p2010',
      banco: async () => ativo === 'bar'
    };
    const observado = await medir[caso.fluxo]();
    assert.equal(observado, caso.condicao === 'operante');
    const negativo = caso.fluxo === 'menu' ? 'suspeita' : 'falha_funcional';
    assert.equal(r.status, observado ? 'atendido' : negativo);
    let controleMouse = null;
    if (!observado && caso.fluxo !== 'menu') {
      if (caso.fluxo === 'ibge') {
        await page.locator('#p2010 circle').click();
        controleMouse = await page.locator('#valor').isVisible()
          && (await page.locator('#valor').textContent()) === '2010: 98,20 %';
      } else {
        await page.locator('#bar').click();
        controleMouse = await page.locator('#barras').isVisible();
      }
      assert.equal(controleMouse, true);
    }
    return {...caso, transicao:target.id, referencia:observado?'saida_observada':'saida_ausente',
      status:r.status, elementoComFoco:ativo, controleMouse,
      teclas:executor.inputs.map(input=>input.key)};
  });
}

async function medir(browser, caso, metodo, semente) {
  const modelo = modelos[caso.fluxo];
  const tentadas = new Set(), cobertas = new Set(), bloqueadas = new Set(), eventos = [];
  const agente = metodo === 'bfs' ? null : new Aprendiz();
  let total = 0, episodios = 0, parada = 'limite_de_episodios';
  try {
    if (agente) await agente.init(configuracao, semente, metodo);
    for (let i=1; i<=configuracao.episodios && total<configuracao.limiteGlobal; i++) {
      if (cobertas.size === modelo.transicoes.length) { parada = 'cobertura_completa'; break; }
      if (metodo === 'bfs' && !proximaBfs(modelo, modelo.inicial, tentadas, bloqueadas)) {
        parada = 'sem_alvos_alcancaveis'; break;
      }
      episodios = i;
      const teto = Math.min(configuracao.limitePassos, configuracao.limiteGlobal-total);
      await comPagina(browser, caso, teto, async (executor, m) => {
        let estado = m.inicial, obs = await executor.obs();
        const visitadas = new Set();
        assert.equal(confereEstado(m, estado, obs), true);
        while (executor.passos < teto && cobertas.size < m.transicoes.length) {
          const opcoes = habilitadas(m, estado);
          if (!opcoes.length) break;
          const antes = chaveEstado(m, estado, obs, visitadas, teto-executor.passos);
          const escolha = agente ? await agente.choose(antes, opcoes.map(t => t.action)) : null;
          const transicao = agente
            ? opcoes.find(t => t.action === escolha.action)
            : proximaBfs(m, estado, tentadas, bloqueadas);
          if (!transicao) break;
          const fim = await executor.executar(transicao, obs);
          const atendido = fim.status === 'atendido';
          const novidade = atendido && !visitadas.has(transicao.id);
          const novoEstado = atendido ? transicao.to : estado;
          if (fim.reason !== 'limite_passos') {
            assert.notEqual(fim.status,'inconclusivo',fim.reason);
            tentadas.add(transicao.id);
            if (!atendido) bloqueadas.add(transicao.id);
          }
          if (atendido) {
            visitadas.add(transicao.id);
            cobertas.add(transicao.id);
          }
          const saldo = teto-executor.passos;
          const term = !atendido || saldo === 0 || cobertas.size === m.transicoes.length
            || !habilitadas(m, novoEstado).length;
          if (agente && fim.status !== 'inconclusivo') {
            const depois = chaveEstado(m, novoEstado, fim.after, visitadas, saldo);
            await agente.learn(antes, transicao.action, (novidade?100:0)-fim.cost,
              depois, habilitadas(m, novoEstado).map(t=>t.action), term);
          }
          const entradaInicial = executor.inputs.length - fim.cost;
          eventos.push({episodio:i, transicao:transicao.id, status:fim.status,
            custo:fim.cost, total:total+executor.passos, corteDuranteAcao:fim.reason==='limite_passos',
            teclas:executor.inputs.slice(entradaInicial).map(input=>input.key)});
          estado = novoEstado;
          obs = fim.after;
          if (term) break;
        }
        total += executor.passos;
      });
    }
  } finally {
    agente?.close();
  }
  if (total === configuracao.limiteGlobal) parada = 'limite_de_teclas';
  if (cobertas.size === modelo.transicoes.length) parada = 'cobertura_completa';
  const alvo = alvos[caso.fluxo];
  const divergencia = eventos.find(e => e.transicao === alvo
    && ['suspeita','falha_funcional'].includes(e.status));
  const cobertura = configuracao.cortes.map(corte => new Set(
    eventos.filter(e=>e.total<=corte&&e.status==='atendido').map(e=>e.transicao)).size);
  return {...caso, metodo, semente, total, episodios, parada, cobertas:[...cobertas],
    cobertura, primeiraDivergencia:divergencia?.total??null, eventos};
}

const mediana = entradas => {
  if(!entradas.length) return null;
  const s = [...entradas].sort((a,b)=>a-b);
  return (s[Math.floor((s.length-1)/2)] + s[Math.floor(s.length/2)])/2;
};
const resumirMedidas = entradas => 
  entradas.length ? { mediana:mediana(entradas), min:Math.min(...entradas), max:Math.max(...entradas) } : null;
function resumoPorCaso(exec) {
  return casos.map(caso => ({...caso, transicoes:modelos[caso.fluxo].transicoes.length,
    resultados:Object.fromEntries(['qlearning','aleatorio','bfs'].map(metodo => {
      const amostra = exec.filter(r=>r.fluxo===caso.fluxo&&r.condicao===caso.condicao&&r.metodo===metodo);
      const divergencias = amostra.map(r=>r.primeiraDivergencia).filter(n=>n!==null);
      return [metodo,{ n:amostra.length,
        cobertura:configuracao.cortes.map((_,i)=>resumirMedidas(amostra.map(r=>r.cobertura[i]))),
        divergencias:{ n:divergencias.length, teclas:resumirMedidas(divergencias) },
        teclas:resumirMedidas(amostra.map(r=>r.total)) }];
    }))
  }));
}

const horario = new Date().toISOString().replaceAll(':', '-');
const destino = path.resolve(process.argv[2] ?? path.join('resultados', `comparacao-controlada-${horario}`));
await fs.mkdir(path.dirname(destino), {recursive:true});
await fs.mkdir(destino).catch(erro => {
  if (erro.code === 'EEXIST') {
    throw new Error(`A pasta ${destino} já existe. Informe um destino novo para a execução.`);
  }
  throw erro;
});
console.log(`Resultados da comparação em ${destino}`);
const browser = await chromium.launch({headless:true, executablePath:process.env.CHROMIUM_EXECUTAVEL});
try {
  const controles = [];
  for (const caso of [...casos,...casos.filter(c=>c.condicao==='operante').map(c=>({...c,condicao:'estrutura_alterada'}))]) {
    controles.push(await conferirOraculo(browser, caso));
  }
  await fs.writeFile(path.join(destino,'oraculos.json'), JSON.stringify(controles,null,2));
  const tarefas = casos.flatMap(c=>[
    [c,'bfs',null],
    ...configuracao.sementes.flatMap((s,i)=>
      (i%2?['aleatorio','qlearning']:['qlearning','aleatorio']).map(m=>[c,m,s]))
  ]);
  const registros = [];
  const trabalhadores = Array.from({length:4},async()=>{
    while(tarefas.length){
      const tarefa = tarefas.shift();
      const registro = await medir(browser,...tarefa);
      registros.push(registro);
      await fs.appendFile(path.join(destino,'execucoes.jsonl'),JSON.stringify(registro)+'\n');
      if (registros.length%15===0) console.log(`${registros.length} execuções concluídas`);
    }
  });
  await fs.writeFile(path.join(destino,'execucoes.jsonl'),'');
  const conclusoes = await Promise.allSettled(trabalhadores);
  const erros = conclusoes.filter(r=>r.status==='rejected').map(r=>r.reason);
  if (erros.length) throw new AggregateError(erros,'Erro na comparação');
  assert.equal(registros.length, casos.length*(1+2*configuracao.sementes.length));
  const resumo = { chromium:browser.version(), node:process.version, configuracao,
    totalExecucoes:registros.length, resultados:resumoPorCaso(registros) };
  await fs.writeFile(path.join(destino,'resumo.json'),JSON.stringify(resumo,null,2));
} finally {
  await browser.close();
}
