// Páginas sintéticas com o mesmo contrato de observação dos três adaptadores.
// Nenhum recurso dos portais é carregado pelo navegador.
const pad = n => Array.from({length:n}, (_,i) => `<button type="button">Anterior ${i+1}</button>`).join('');

const paginas = {
  menu: c => `
    ${pad(3+c.variante)}
    <a href="#menu" class="toggle-main-navigation" aria-expanded="false">Menu</a>
    <nav class="navigation-wrapper" hidden>
      <div id="main-navigation"><ul>
        <li><a id="primeiro" href="#primeiro">Primeiro link</a></li>
        <li><a id="segundo" href="#segundo">Segundo link</a></li>
      </ul></div>
    </nav>
    <script>
      const controle = document.querySelector('.toggle-main-navigation');
      const menu = document.querySelector('nav');
      function toggle(open) {
        menu.hidden = !open;
        controle.setAttribute('aria-expanded', String(open));
        if (open && ${c.condicao !== 'barreira'}) document.getElementById('primeiro').focus();
        if (!open) controle.focus();
      }
      controle.addEventListener('click', e => { e.preventDefault(); toggle(menu.hidden); });
      menu.addEventListener('keydown', e => { if (e.key === 'Escape') toggle(false); });
      if (${c.condicao === 'estrutura_alterada'}) controle.className = 'menu-novo';
    </script>`,
  ibge: c => `
    ${pad(4+c.variante)}
    <main><h1>Escolarização</h1>
      <svg width="270" height="80">
        <g id="p2010" focusable="true" tabindex="0"><title>2010</title><circle cx="35" cy="40" r="14"></circle></g>
        <g id="p2022" focusable="true" tabindex="0"><title>2022</title><circle cx="105" cy="40" r="14"></circle></g>
        <text id="valor" role="tooltip" x="130" y="47" visibility="hidden">2010: 98,20 %</text>
      </svg>
      <button id="notas" type="button">Notas e fontes</button>
      <div class="fontes-container" hidden>Identificação da fonte</div>
    </main>
    <script>
      const ponto = document.getElementById('p2010');
      const valor = document.getElementById('valor');
      function exibir(show) { valor.setAttribute('visibility', show ? 'visible' : 'hidden'); }
      ponto.addEventListener('click', () => exibir(true));
      ponto.addEventListener('blur', () => exibir(false));
      if (${c.condicao !== 'barreira'}) ponto.addEventListener('keydown', e => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); exibir(true); }
      });
      document.getElementById('notas').addEventListener('click', () => {
        const notas = document.querySelector('.fontes-container');
        notas.hidden = !notas.hidden;
      });
      if (${c.condicao === 'estrutura_alterada'}) document.querySelector('.fontes-container').remove();
    </script>`,
  banco: c => `
    ${pad(5+c.variante)}
    <main id="mainChart">
      <a id="licenca" class="info-b" href="#licenca">Licença</a>
      <span class="tab-item"><a id="line" class="active" ${c.condicao==='barreira'?'':'tabindex="0"'}>Line</a></span>
      <span class="tab-item"><a id="bar" ${c.condicao==='barreira'?'':'tabindex="-1"'}>Bar</a></span>
      <span class="tab-item"><a id="map">Map</a></span>
      <button id="ContextualDropdown">Also Show</button>
      <button class="share">Share</button><button class="openinnew">Details</button>
      <div class="view chart">
        <svg id="linhas" class="line-chart" width="190" height="45"><path d="M0 40L160 9" stroke="black"/></svg>
        <svg id="barras" class="bar-chart" style="display:none" width="190" height="45"><rect x="10" y="10" width="20" height="35"/></svg>
      </div>
    </main>
    <script>
      const line = document.getElementById('line'), bar = document.getElementById('bar');
      function trocar() {
        line.classList.remove('active');
        bar.classList.add('active');
        document.getElementById('linhas').style.display = 'none';
        document.getElementById('barras').style.display = '';
      }
      line.addEventListener('keydown', e => { if (e.key === 'ArrowRight') bar.focus(); });
      bar.addEventListener('keydown', e => { if (e.key === 'Enter') trocar(); });
      bar.addEventListener('click', trocar);
      if (${c.condicao === 'estrutura_alterada'}) document.getElementById('map').remove();
    </script>`
};

export function paginaControle(c) {
  return `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>Controle local</title>
    <body>${paginas[c.fluxo](c)}</body></html>`;
}

export const casos = Object.keys(paginas).flatMap(fluxo =>
  ['operante','barreira'].map(condicao => ({fluxo, condicao, variante: 0}))
);
