# Cronos — cronogramas de projetos e paradas

Programa de computador (Windows) para planejar **projetos** e **paradas de manutenção** no estilo MS Project:
Gráfico de Gantt, caminho crítico, linha de base, recursos e painel de acompanhamento.

## Como instalar (Windows)

1. Abra a página de downloads: **https://github.com/viottoD/clicandoamor/releases/tag/cronos-ultima**
2. Baixe **`Cronos-Instalador.exe`** e execute.
   - Se aparecer *"O Windows protegeu o computador"*, clique em **Mais informações → Executar assim mesmo**
     (o programa não tem assinatura digital paga, por isso o aviso).
3. Siga o instalador. O atalho **Cronos** fica na Área de Trabalho e no Menu Iniciar.

Prefere não instalar? Baixe **`Cronos-Portatil.exe`**: ele abre direto, sem instalação.

### Atualizações

O programa instalado procura versão nova ao abrir e a cada 30 minutos. Quando existe, aparece
**"Nova versão disponível"** na barra lateral: um clique em **Atualizar agora** baixa, instala e
reabre o Cronos já atualizado, sem perder os projetos. Também dá para procurar manualmente em
**ⓘ (Ajuda) → Procurar atualizações**. Na versão portátil o botão abre a página de download.

Link direto do instalador mais novo:
https://github.com/viottoD/clicandoamor/releases/download/cronos-ultima/Cronos-Instalador.exe

## O que ele faz

- **Gantt** com tabela editável (nome, duração, início, término, predecessoras, % concluído, recursos)
  e gráfico sincronizado. Arraste a barra para mover e a ponta para mudar a duração.
- **Estrutura de tópicos (EDT)**: fases e subtarefas com recuo, recolher e expandir.
- **Vínculos** término-início (TI), início-início (II), término-término (TT) e início-término (IT), com latência.
- **Caminho crítico** e folga total calculados automaticamente.
- **Marcos**, restrição "não iniciar antes de", calendário com dias úteis e feriados.
- **Linha de base**: guarda o plano original e mostra a variação.
- **Recursos**: capacidade, custo por hora, carga semanal e alerta de superalocação.
- **Painel**: progresso real × planejado, curva S, progresso por fase, marcos, atrasadas e críticas.
- **Exportar**: PDF (A3), planilha CSV para Excel, MS Project XML e arquivo `.cronos` para enviar a outra pessoa.
- **Importar**: arquivos `.cronos` e **XML do MS Project** (no MS Project: *Arquivo → Salvar como → XML*).
- Salvamento automático, desfazer/refazer, tema claro e escuro.

## Onde os projetos ficam salvos

Cada projeto é um arquivo `.cronos` com o nome do projeto. A pasta padrão é **Documentos\Cronos\projetos**,
mas dá para escolher outra no botão de **pasta** (rodapé da barra lateral) → **Trocar a pasta dos projetos…**.
Pode ser uma pasta do OneDrive, Google Drive ou da rede. Ao trocar, os projetos atuais são copiados para a pasta nova.
Projetos excluídos vão para a subpasta `lixeira`.

## Versão web (sem instalar)

A mesma tela roda no navegador. No **Chrome ou Edge**, ela pede para escolher uma pasta do computador e salva
os projetos lá como arquivos `.cronos`, iguais aos do programa instalado. Em outros navegadores, os projetos
ficam guardados no próprio navegador; use **Exportar → Arquivo Cronos** para ter uma cópia.

## Atalhos

| Tecla | Ação |
|---|---|
| Insert | Nova tarefa |
| F2 / Shift+F2 | Renomear / informações da tarefa |
| Alt+Shift+→ / ← | Virar subtarefa / subir nível |
| Alt+↑ / ↓ | Mover tarefa |
| Ctrl+F2 | Vincular as tarefas selecionadas |
| Delete | Excluir |
| Ctrl+Z / Ctrl+Y | Desfazer / refazer |
| Ctrl+roda do mouse | Zoom na linha do tempo |
| Ctrl+P | PDF |

## Rodar a partir do código

```bash
cd cronos-desktop
npm install
npm start
```

O instalador é gerado automaticamente pelo GitHub Actions a cada mudança nesta pasta
(`.github/workflows/cronos-windows.yml`) e publicado na página de Releases.
