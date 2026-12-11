'use strict';
(() => {
  C.newProject = ({ name, kind, start } = {}) => ({
    id: C.uid(),
    name: name || 'Novo projeto',
    kind: kind || 'projeto',
    start: start || C.mondayOf(C.today()),
    owner: '',
    description: '',
    hoursPerDay: 8,
    calendar: { workdays: [1, 2, 3, 4, 5], holidays: [] },
    tasks: [],
    resources: [],
    created: new Date().toISOString(),
    updated: new Date().toISOString(),
  });

  // Monta um projeto a partir de uma lista compacta:
  // [nível, nome, duração, predecessoras (linhas, ex.: '3' ou '3II+1'), %, recursos ('Nome' ou 'Nome:50')]
  function build(P, rows, resources) {
    P.resources = resources.map((r, i) => ({ id: C.uid(), name: r[0], role: r[1], capacity: 8, cost: r[2], color: C.colorFor(i) }));
    const byName = new Map(P.resources.map((r) => [r.name, r.id]));
    P.tasks = rows.map((r) => ({ id: C.uid(), level: r[0], name: r[1], duration: r[2] ?? 1, preds: [], pct: r[4] || 0, res: [], notes: '' }));
    rows.forEach((r, i) => {
      if (r[3]) {
        P.tasks[i].preds = String(r[3]).split(',').map((s) => {
          const m = s.trim().match(/^(\d+)(TI|II|TT|IT)?([+-]\d+)?$/);
          return { id: P.tasks[+m[1] - 1].id, type: C.LINK_EN[m[2] || 'TI'], lag: m[3] ? +m[3] : 0 };
        });
      }
      if (r[5]) {
        P.tasks[i].res = r[5].split(',').map((s) => { const [n, u] = s.split(':'); return { id: byName.get(n.trim()), units: u ? +u : 100 }; });
      }
    });
    return P;
  }

  C.sampleShutdown = () => {
    const start = C.addDays(C.mondayOf(C.today()), -7);
    const P = C.newProject({ name: 'Parada programada — Caldeira 02', kind: 'parada', start });
    P.owner = 'Planejamento de Manutenção';
    P.description = 'Parada anual para inspeção, troca de tubos e testes da caldeira.';
    P.calendar.workdays = [1, 2, 3, 4, 5, 6];
    return build(P, [
      [0, 'Preparação', null],
      [1, 'Reunião de abertura e escopo', 1, '', 100, 'Planejador'],
      [1, 'Emissão das permissões de trabalho', 2, '2', 100, 'Técnico de segurança'],
      [1, 'Bloqueio e isolamento de energias', 1, '3', 100, 'Eletricista,Mecânico A'],
      [1, 'Montagem de andaimes', 3, '4', 60, 'Montador de andaime:100'],
      [1, 'Liberação da área', 0, '5'],
      [0, 'Execução', null],
      [1, 'Abertura dos bocais de visita', 1, '6', 0, 'Mecânico A,Mecânico B'],
      [1, 'Limpeza interna', 2, '8', 0, 'Mecânico B'],
      [1, 'Inspeção visual e medição de espessura', 2, '9', 0, 'Inspetor'],
      [1, 'Troca de tubos danificados', 4, '10', 0, 'Soldador,Mecânico A'],
      [1, 'Ensaios não destrutivos das soldas', 2, '11TI-1', 0, 'Inspetor:50'],
      [1, 'Revisão das válvulas de segurança', 3, '8', 0, 'Mecânico B'],
      [1, 'Revisão do painel elétrico do queimador', 2, '8II+1', 0, 'Eletricista'],
      [1, 'Teste hidrostático', 1, '12,13', 0, 'Inspetor,Mecânico A'],
      [0, 'Retorno', null],
      [1, 'Fechamento dos bocais', 1, '15', 0, 'Mecânico A,Mecânico B'],
      [1, 'Desmontagem de andaimes', 2, '17', 0, 'Montador de andaime'],
      [1, 'Remoção de bloqueios', 1, '18,14', 0, 'Eletricista,Técnico de segurança'],
      [1, 'Partida assistida e testes', 1, '19', 0, 'Mecânico A,Eletricista,Planejador:50'],
      [1, 'Equipamento liberado para operação', 0, '20'],
    ], [
      ['Planejador', 'Planejamento', 85],
      ['Técnico de segurança', 'Segurança', 70],
      ['Mecânico A', 'Mecânica', 65],
      ['Mecânico B', 'Mecânica', 65],
      ['Eletricista', 'Elétrica', 70],
      ['Soldador', 'Caldeiraria', 80],
      ['Inspetor', 'Inspeção', 110],
      ['Montador de andaime', 'Apoio', 45],
    ]);
  };

  C.sampleProject = () => {
    const start = C.addDays(C.mondayOf(C.today()), -14);
    const P = C.newProject({ name: 'Instalação de novo compressor de ar', kind: 'projeto', start });
    P.owner = 'Engenharia';
    P.description = 'Compra, obra civil, montagem e comissionamento de um compressor.';
    return build(P, [
      [0, 'Engenharia e compras', null],
      [1, 'Especificação técnica', 5, '', 100, 'Engenheiro'],
      [1, 'Cotação e aprovação', 8, '2', 70, 'Compras'],
      [1, 'Pedido de compra emitido', 0, '3'],
      [1, 'Fabricação e entrega do compressor', 30, '4', 0, ''],
      [0, 'Obra civil', null],
      [1, 'Projeto da base', 4, '2', 100, 'Engenheiro'],
      [1, 'Execução da base de concreto', 8, '7,4', 0, 'Equipe civil'],
      [1, 'Cura do concreto', 7, '8', 0, ''],
      [0, 'Montagem', null],
      [1, 'Posicionamento e nivelamento', 2, '5,9', 0, 'Equipe mecânica'],
      [1, 'Tubulação de ar comprimido', 6, '11', 0, 'Equipe mecânica'],
      [1, 'Alimentação elétrica e painel', 5, '11', 0, 'Equipe elétrica'],
      [1, 'Comissionamento', 3, '12,13', 0, 'Engenheiro,Equipe mecânica:50,Equipe elétrica:50'],
      [0, 'Entrega do projeto', 0, '14'],
    ], [
      ['Engenheiro', 'Engenharia', 120],
      ['Compras', 'Suprimentos', 60],
      ['Equipe civil', 'Obras', 90],
      ['Equipe mecânica', 'Mecânica', 95],
      ['Equipe elétrica', 'Elétrica', 95],
    ]);
  };
})();
